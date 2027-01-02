import { formatMoney } from "@geiger/pay";

import { eventById, recordById, rows } from "@/lib/conference/db";
import { isId } from "@/lib/conference/links";
import { factTable, organizerName, p } from "@/lib/conference/mail";
import { sendSuiteEmail } from "@/lib/email/client";
import { eventCurrency } from "@/lib/events/currencies";
import { anyBlocked } from "@/lib/events/page_access/blocked";
import { getSaleEvent } from "@/lib/events/sale_event";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { safeZone } from "@/lib/meetings/time";
import { findMembershipSession } from "@/lib/memberships/checkout";
import { disputeStatus } from "@/lib/orders/dispute_rules";
import { openCheckout } from "@/lib/pay/open_checkout";
import { returnPayment } from "@/lib/pay/return_payment";
import { confirmChannel, projectCurrency, projectPayments, saleChannel, stripeForChannel } from "@/lib/pay/server";
import { emailShell } from "@/lib/sourcing/email";
import { adminClient } from "@/lib/supabase/admin";

import { activePurchase, daysText, priceOf, untilText } from "./room_sales.js";
import { eventIdsOf, itemState, saleOf } from "./rooms.js";

// Selling one room or film on its own. The database decides who has access (20270102180000); this file moves the money and tells the buyer.

const DAY = 86_400_000;
const MINUTE = 60_000;
// Stripe keeps its page open for at least 30 minutes.
const PAY_MS = 31 * MINUTE;
const COLUMNS = "id,project_id,event_id,record_id,item_name,item_kind,buyer_email,buyer_name,kind,rent_days,amount_minor,tax_minor,currency,status,expires_at,stripe_payment_intent_id,stripe_account,channel,refunded_minor,refunded_at,told_at,created_at";
const fail = (error, status = 400) => ({ error, status });
const idOf = (value) => (typeof value === "string" ? value : value?.id || null);
const now = () => new Date().toISOString();
const channelOf = (q) => ({ kind: q.channel, stripeAccount: q.stripe_account });
const moneyOf = (q, minor = q.amount_minor) => formatMoney(Number(minor), q.currency, "en-US");

const purchaseBy = async (sb, column, value) => (await rows(sb.from("room_purchases").select(COLUMNS).eq(column, value).limit(1), "purchase"))[0] || null;
const mark = (sb, id, change) => rows(sb.from("room_purchases").update(change).eq("id", id).select("id"), "purchase");

async function call(sb, name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}

// Which items these addresses paid for: item => the purchase that opens it now, or null.
export async function purchaseCheck(sb, projectId, emails) {
  const held = emails.length ? await rows(sb.from("room_purchases").select("id,record_id,kind,status,expires_at").eq("project_id", projectId).in("buyer_email", emails).eq("status", "paid"), "purchases") : [];
  return (item) => activePurchase(held, item.id);
}

// The currency and tax an item sells with: those of the first event it belongs to. Null when that event is gone.
export async function saleTerms(item) {
  const [eventId] = eventIdsOf(item.config);
  const event = eventId ? await getSaleEvent(eventId) : null;
  return event?.projectId === item.project_id ? { currency: eventCurrency(event), tax: event.tax } : null;
}

// Opens the payment page for a locked item. `found` is the Watch page's own answer about it, so the price and the rules come from what is saved.
export async function startRoomPurchase({ visitor, found, kind, shown, baseUrl }) {
  const { sb, event, emails, email } = visitor;
  const { item, state, need, full } = found;
  if (!emails.length) return fail("Sign in first, so we know who it's for.", 401);
  if (!need || need === "register") return fail("You already have access to this.", 409);
  const sale = saleOf(item, state);
  const amount = kind === "rent" ? sale?.rent : sale?.buy;
  if (need !== "buy" || !amount) return fail("This isn't for sale any more.", 409);
  if (full) return fail("This webinar is full.", 409);
  if (await anyBlocked(event.project_id, emails)) return fail("This email address can't buy this. Contact the organizer.", 403);
  const terms = await saleTerms(item);
  if (!terms) return fail("This isn't for sale any more.", 409);
  const price = priceOf(amount, terms);
  if (Number(shown) !== price.total) return fail("The price has changed. Please check the new price.", 409);
  const route = await saleChannel(event.project_id, "this can't be bought online yet");
  if (route.error) return route;

  const name = String(item.name || "Recording").slice(0, 200);
  const [row] = await rows(
    sb.from("room_purchases").insert({
      project_id: event.project_id, event_id: event.id, record_id: item.id, item_name: name, item_kind: item.module, buyer_email: email, buyer_name: String(visitor.name || "").slice(0, 200),
      kind, rent_days: kind === "rent" ? sale.days : null, amount_minor: price.total, tax_minor: price.tax, currency: terms.currency,
    }).select("id"),
    "purchase",
  );
  const page = `${baseUrl}/e/${event.id}/watch`;
  try {
    const url = await openCheckout({
      channel: route.channel,
      projectId: event.project_id,
      reference: event.id,
      items: [
        { name: (kind === "rent" ? `${name}, rented for ${daysText(sale.days)}` : name).slice(0, 250), amount: price.price, quantity: 1 },
        ...price.lines.filter((l) => l.amount > 0).map((l) => ({ name: `${l.name} (${l.percent}%)`, amount: l.amount, quantity: 1 })),
      ],
      currency: terms.currency,
      successUrl: `${page}?bought=${row.id}&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: page,
      email,
      expiresAt: Date.now() + PAY_MS,
      metadata: { kind: "room_purchase", roomPurchaseId: row.id, eventId: event.id },
    });
    return { url };
  } catch (error) {
    await sb.from("room_purchases").delete().eq("id", row.id).eq("status", "open");
    throw error;
  }
}

async function send(q, key, { subject, organizer, body, cta = null }) {
  // An erased buyer has no address any more.
  if (!q.buyer_email) return true;
  const result = await sendSuiteEmail({
    template: "events.room_purchase", to: q.buyer_email, subject,
    html: emailShell({ eyebrow: organizer, heading: subject, body: p(`Hi ${q.buyer_name || "there"},`) + body, cta, footer: "Sent by Geiger Events on behalf of the event organiser." }),
    idempotencyKey: `room-purchase:${q.id}:${key}`,
  });
  if (!result?.ok) console.error("[room_sales.email]", q.id, key, result?.error || "not sent");
  return Boolean(result?.ok);
}

// The receipt, or the news that the money went back. About their own payment, so it goes out whatever the team switched off.
async function tell(sb, q, baseUrl) {
  if (q.told_at) return true;
  const event = await eventById(sb, q.event_id);
  const organizer = await organizerName(sb, q.project_id, event);
  const zone = safeZone(event?.timezone);
  const record = q.record_id ? await recordById(sb, q.record_id, q.item_kind) : null;
  const starts = Date.parse(record?.starts_at) > Date.now() ? untilText(record.starts_at, zone) : "";
  const sent = await send(q, q.status, q.status === "paid"
    ? {
        organizer, subject: `Your receipt: ${q.item_name}`,
        body: p(q.kind === "rent" ? `You rented ${q.item_name} for ${daysText(q.rent_days)}. It closes by itself when the time is up.` : `You bought ${q.item_name}. It's yours to watch for as long as the organizer keeps it up.`)
          + factTable([["Paid", moneyOf(q)], ["Tax included", Number(q.tax_minor) > 0 ? moneyOf(q, q.tax_minor) : ""], ["Starts", starts], ["Watch until", q.kind === "rent" ? untilText(q.expires_at, zone) : ""], ["Event", event?.name], ["Receipt number", q.id.slice(0, 8).toUpperCase()]])
          + p(`Sign in with ${q.buyer_email} to open it.`),
        cta: event ? { url: `${baseUrl}/e/${event.id}/watch?room=${q.record_id}`, label: starts ? "Open The Watch Page" : "Watch Now" } : null,
      }
    : {
        organizer, subject: `Your payment for ${q.item_name} was sent back`,
        body: p(`We couldn't use your payment for ${q.item_name}: it's no longer available, or you already had it.`) + p(`Your ${moneyOf(q)} is on its way back to you in full. It can take a few days to show.`),
      });
  if (sent) await mark(sb, q.id, { told_at: now() });
  return sent;
}

// A payment that couldn't be used goes back once. Throws when Stripe refuses, so the notice is sent again and the money isn't forgotten.
async function sendBack(sb, q, baseUrl) {
  if (!q.refunded_at) {
    await returnPayment(q.stripe_payment_intent_id, channelOf(q), { kind: "room_purchase", roomPurchaseId: q.id });
    await mark(sb, q.id, { refunded_at: now(), refunded_minor: q.amount_minor });
  }
  return tell(sb, q, baseUrl);
}

// The payment came in: the buyer gets access, or the money goes back. The webhooks and the page they return to all call this; every step can run twice.
export async function settleRoomPurchase(session, { channel, confirm, base }) {
  const sb = adminClient();
  const found = isId(session.metadata?.roomPurchaseId) ? await purchaseBy(sb, "id", session.metadata.roomPurchaseId) : null;
  if (!found || !(await confirm(session, channel, { projectId: found.project_id }))) return null;
  const intent = idOf(session.payment_intent);
  const outcome = await call(sb, "book_room_purchase", {
    p_purchase: found.id, p_session: session.id, p_intent: intent, p_account: channel.stripeAccount || null, p_channel: channel.kind, p_amount_minor: session.amount_total, p_currency: session.currency,
  });
  if (outcome === "missing") return null;
  if (outcome === "other") {
    await returnPayment(intent, channel, { kind: "room_purchase", roomPurchaseId: found.id });
    return { returned: true };
  }
  const q = await purchaseBy(sb, "id", found.id);
  if (outcome === "returned") {
    await sendBack(sb, q, base);
    return { returned: true };
  }
  if (q.told_at || q.status !== "paid") return { already: true };

  // A refund made in Stripe before this message arrived found no purchase to end, so ask Stripe before saying it's theirs.
  const { stripe, options } = stripeForChannel(channel);
  const payment = await stripe.paymentIntents.retrieve(intent, { expand: ["latest_charge"] }, options);
  if (payment.latest_charge?.amount_refunded > 0) {
    await noteRoomRefund(intent, payment.latest_charge.amount_refunded);
    if (payment.latest_charge.amount_refunded >= Number(q.amount_minor)) return { refunded: true };
  }
  await tell(sb, q, base);
  return { booked: true };
}

const SEEN = { open: "waiting", paid: "done", refunded: "refunded", returned: "returned" };

// How a purchase stands, for the page the buyer comes back to. With Stripe's session id it finishes the purchase itself, in case the webhook is late.
export async function roomPurchaseStatus(visitor, { id, sessionId }, baseUrl) {
  const { sb, emails } = visitor;
  const mine = async () => {
    const q = isId(id) ? await purchaseBy(sb, "id", id) : null;
    return q && emails.includes(q.buyer_email) ? q : null;
  };
  let q = await mine();
  if (!q) return fail("This purchase wasn't found.", 404);
  if (q.status === "open" && /^cs_[A-Za-z0-9_]+$/.test(String(sessionId || ""))) {
    try {
      const paid = await findMembershipSession(sessionId);
      if (paid?.session.payment_status === "paid" && paid.session.metadata?.roomPurchaseId === q.id) {
        await settleRoomPurchase(paid.session, { channel: paid.channel, confirm: confirmChannel, base: baseUrl });
        q = await mine();
      }
    } catch (error) {
      console.error("[room_sales.return]", q.id, error);
    }
  }
  return { status: SEEN[q.status], roomId: q.record_id, until: q.expires_at || "" };
}

// Records how much of a payment has gone back so far, wherever the refund was made. True when it was one of these purchases and something changed.
export async function noteRoomRefund(intent, refundedMinor) {
  const sb = adminClient();
  const result = await call(sb, "refund_room_purchase", { p_intent: intent, p_refunded_minor: refundedMinor });
  if (result === "ended") {
    const q = await purchaseBy(sb, "stripe_payment_intent_id", intent);
    await send(q, "refunded", {
      organizer: await organizerName(sb, q.project_id, await eventById(sb, q.event_id)), subject: `Your payment for ${q.item_name} was refunded`,
      body: p(`${moneyOf(q)} is on its way back to you. It can take a few days to show.`) + p(`${q.item_name} is closed for you again.`),
    });
  }
  return result === "ended" || result === "part";
}

// The Refund button: everything that hasn't gone back yet, and the access with it.
export async function refundRoomPurchase(id) {
  const q = await purchaseBy(adminClient(), "id", id);
  if (q?.status !== "paid") return fail("This purchase isn't paid any more, so there's nothing to refund.", 409);
  try {
    await returnPayment(q.stripe_payment_intent_id, channelOf(q), { kind: "room_purchase", roomPurchaseId: q.id });
  } catch (error) {
    console.error("[room_sales.refund]", q.id, error);
    return fail("Stripe couldn't send the money back. Check the payment in Stripe, then try again.", 502);
  }
  await noteRoomRefund(q.stripe_payment_intent_id, Number(q.amount_minor));
  return { refunded: true };
}

// A cardholder's bank took the whole payment back for good: the access ends too. True when it was one of these purchases.
export async function noteRoomDispute(dispute) {
  const sb = adminClient();
  const intent = idOf(dispute.payment_intent);
  const q = intent ? await purchaseBy(sb, "stripe_payment_intent_id", intent) : null;
  if (!q) return false;
  if (disputeStatus(dispute.status) === "Lost" && dispute.amount >= q.amount_minor - q.refunded_minor) await call(sb, "refund_room_purchase", { p_intent: intent, p_refunded_minor: Number(q.amount_minor) });
  return true;
}

// Whether this project can take money for a room, and in which currency, for the access settings. `eventId` may be empty.
export async function sellingState(projectId, eventId) {
  const [route, payments, event] = await Promise.all([saleChannel(projectId), projectPayments(projectId), eventId ? getSaleEvent(eventId) : null]);
  const own = event?.projectId === projectId ? event : null;
  return {
    ready: !route.error,
    demo: route.channel?.kind === "demo",
    // Square and PayPal only take ticket orders, so they can't stand in for Stripe here.
    otherProvider: payments.cardProvider !== "stripe" || payments.paypal,
    currency: own ? eventCurrency(own) : await projectCurrency(projectId),
  };
}

// What someone bought or rented and can open now: [{ item, state, purchase, eventId, eventName }]. `only` narrows it to one item.
export async function purchasedItems(sb, email, { only = "" } = {}) {
  const query = sb.from("room_purchases").select("id,record_id,event_id,kind,status,expires_at").eq("buyer_email", email).eq("status", "paid").not("record_id", "is", null);
  const held = await rows((only ? query.eq("record_id", only) : query).order("paid_at", { ascending: false }).limit(200), "purchases");
  const ids = [...new Set(held.map((q) => q.record_id))].filter((id) => activePurchase(held, id));
  if (!ids.length) return [];
  const items = await rows(sb.from("conference_records").select("id,module,name,status,cover_url,config,project_id,starts_at,ends_at,created_at").in("id", ids).is("deleted_at", null), "bought");
  const eventOf = (item) => eventIdsOf(item.config)[0] || activePurchase(held, item.id).event_id || "";
  const eventIds = [...new Set(items.map(eventOf).filter(Boolean))];
  const names = new Map((eventIds.length ? await rows(sb.from("events").select("id,name").in("id", eventIds).is("deleted_at", null), "events") : []).map((e) => [e.id, e.name || ""]));
  return items.flatMap((item) => {
    const state = itemState(item);
    const eventId = eventOf(item);
    return state ? [{ item, state, purchase: activePurchase(held, item.id), eventId: names.has(eventId) ? eventId : "", eventName: names.get(eventId) || "" }] : [];
  });
}

// How a purchase reads in the members' portal.
export const purchaseLabel = (purchase) => (purchase.kind === "rent" ? "Rented" : "Bought");

// The background job: receipts that couldn't be sent, money Stripe refused to return the first time, and checkouts nobody paid.
export async function finishRoomPurchases({ request = null } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const baseUrl = guestBaseUrl(request);
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  const waiting = await rows(
    sb.from("room_purchases").select(COLUMNS).in("status", ["paid", "returned"]).is("told_at", null).gte("created_at", ago(30 * DAY)).lte("updated_at", ago(2 * MINUTE)).order("created_at", { ascending: false }).limit(20),
    "purchases",
  );
  const counts = { finished: 0, failed: 0 };
  for (const q of waiting) {
    // An address that has refused our email for three days isn't tried again.
    if ((q.status === "paid" || q.refunded_at) && Date.parse(q.created_at) < Date.now() - 3 * DAY) continue;
    const ok = await (q.status === "returned" ? sendBack(sb, q, baseUrl) : tell(sb, q, baseUrl)).catch((error) => {
      console.error("[room_sales.finish]", q.id, error);
      return false;
    });
    counts[ok ? "finished" : "failed"] += 1;
  }
  // A bank transfer can take two weeks, so an unpaid checkout is kept for a month.
  await rows(sb.from("room_purchases").delete().eq("status", "open").lte("created_at", ago(30 * DAY)).select("id"), "unpaid");
  return counts;
}
