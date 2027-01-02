import { formatMoney } from "@geiger/pay";

import { sendSuiteEmail } from "@/lib/email/client";
import { eventGate } from "@/lib/events/page_access/server";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { ownBaseUrl } from "@/lib/net/return_url";
import { notifySponsorDisputed, notifySponsorPaid, notifySponsorRefundDue } from "@/lib/notifications/server";
import { disputeStatus } from "@/lib/orders/dispute_rules";
import { openCheckout } from "@/lib/pay/open_checkout";
import { returnPayment } from "@/lib/pay/return_payment";
import { saleChannel, stripeForChannel } from "@/lib/pay/server";
import { emailShell } from "@/lib/sourcing/email";
import { adminClient } from "@/lib/supabase/admin";

import { eventById, recordById, rows } from "./db.js";
import { ensureLink, isId, linkPath, markSent } from "./links.js";
import { eventFacts, organizerName, p } from "./mail.js";
import { HOLD_REFUSALS, PAY_MINUTES, buyerInput } from "./sponsorship_sale.js";

// Selling a sponsorship on the public sponsor page. The database decides who gets a spot (20270101214500); this file moves the money and tells people.

const DAY = 86_400_000;
const COLUMNS = "id,project_id,event_id,spot_name,amount_minor,currency,company,contact_name,email,status,stripe_payment_intent_id,stripe_account,channel,refunded_minor,sponsor_id,refunded_at,told_at,created_at";
const idOf = (value) => (typeof value === "string" ? value : value?.id || null);
const now = () => new Date().toISOString();
const channelOf = (order) => ({ kind: order.channel, stripeAccount: order.stripe_account });

const orderBy = async (sb, column, value) => (await rows(sb.from("sponsorship_orders").select(COLUMNS).eq(column, value).limit(1), "sponsorship"))[0] || null;
const mark = (sb, id, change) => rows(sb.from("sponsorship_orders").update(change).eq("id", id).select("id"), "sponsorship");

async function call(sb, name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}

// Holds the spot and opens Stripe: { url, id }, or { error, status }.
export async function startSponsorship(sb, request, eventId, body) {
  const gate = await eventGate(request, eventId);
  const event = gate.found && gate.open && !(gate.draft && gate.via !== "staff") ? await eventById(sb, eventId) : null;
  if (!event) return { error: HOLD_REFUSALS.closed, status: 404 };
  const input = buyerInput(body, event.metadata || {});
  if (input.error) return { error: input.error, status: input.closed ? 404 : 400 };
  const sale = await saleChannel(event.project_id, "sponsorships can't be bought online yet");
  if (sale.error) return sale;

  const held = await call(sb, "hold_sponsorship", { p_event: event.id, p_spot: String(body.spotId || ""), p_buyer: input.buyer });
  if (held.error) return { error: HOLD_REFUSALS[held.error] || HOLD_REFUSALS.closed, status: 409 };
  const page = `${ownBaseUrl(request)}/e/${event.id}/sponsor`;
  try {
    const url = await openCheckout({
      channel: sale.channel,
      projectId: event.project_id,
      reference: event.id,
      items: [{ name: `Sponsorship: ${held.name || "Sponsor"}, ${event.name}`.slice(0, 250), amount: held.amount, quantity: 1 }],
      currency: held.currency,
      successUrl: `${page}?bought=${held.id}`,
      cancelUrl: `${page}?cancelled=1`,
      email: input.buyer.email,
      metadata: { kind: "sponsorship", sponsorshipId: held.id, eventId: event.id },
      expiresAt: new Date(Date.now() + PAY_MINUTES * 60_000),
    });
    return { url, id: held.id };
  } catch (error) {
    // Nobody can pay for this hold, so the spot opens again at once. If this fails too, the hold runs out by itself.
    await sb.from("sponsorship_orders").update({ held_until: now() }).eq("id", held.id).eq("status", "held");
    throw error;
  }
}

// How a purchase stands, for the page Stripe sends the buyer back to. Only their browser knows the id.
export async function sponsorshipStatus(sb, eventId, id) {
  const order = isId(id) ? await orderBy(sb, "id", id) : null;
  return order && order.event_id === eventId ? { status: order.status, spotName: order.spot_name } : { error: "This purchase wasn't found.", status: 404 };
}

async function send(order, kind, { subject, body, cta = null, footer = "Sent by Geiger Events on behalf of the event organiser.", organizer }) {
  if (!order.email) return true;
  const result = await sendSuiteEmail({
    template: "events.sponsor_confirmation",
    to: order.email,
    subject,
    html: emailShell({ eyebrow: organizer, heading: subject, body: p(`Hi ${order.contact_name || "there"},`) + body, cta, footer }),
    idempotencyKey: `sponsorship:${order.id}:${kind}`,
  });
  if (!result?.ok) console.error("[sponsorship.email]", order.id, kind, result?.error || "not sent");
  return Boolean(result?.ok);
}

const priceOf = (order) => formatMoney(order.amount_minor, order.currency, "en-US");

// Tells the company how its payment ended. This is about their money, so it goes out whatever the team switched off. The key stops a second one.
async function tell(sb, order, baseUrl) {
  if (order.told_at) return true;
  const event = await eventById(sb, order.event_id);
  const organizer = await organizerName(sb, order.project_id, event);
  const name = event?.name || "the event";
  const spot = order.spot_name || "the sponsorship";
  const partner = order.status === "paid" && order.sponsor_id ? await recordById(sb, order.sponsor_id, "sponsor") : null;
  const link = partner ? await ensureLink(sb, { projectId: order.project_id, kind: "partner", subjectId: partner.id, event, email: order.email }) : null;
  const sent = await send(order, order.status, order.status === "paid"
    ? {
        organizer, subject: `You're sponsoring ${name}`,
        body: p(`Your payment of ${priceOf(order)} for ${spot} went through, so ${order.company} is now a sponsor of ${name}.`) + (event ? eventFacts(event) : "") + (link ? p("Add your logo, description, video and links on your own page.") : ""),
        ...(link ? { cta: { url: `${baseUrl}${linkPath(link)}`, label: "Open your page" }, footer: "Anyone with this link can edit your page and see your leads, so share it only with your team." } : {}),
      }
    : {
        organizer, subject: `Your sponsorship of ${name} wasn't booked`,
        body: p(`${spot} was no longer available when your payment arrived, so nothing was booked.`) + p(`Your ${priceOf(order)} is on its way back to you in full. It can take a few days to show.`),
      });
  if (!sent) return false;
  if (link) await markSent(sb, link);
  await mark(sb, order.id, { told_at: now() });
  return true;
}

// A payment that found no room goes back, once, and the company is told. False when the email still has to go out.
async function sendBack(sb, order, baseUrl) {
  if (!order.refunded_at) {
    try {
      await returnPayment(order.stripe_payment_intent_id, channelOf(order), { kind: "sponsorship", sponsorshipId: order.id });
    } catch (error) {
      await notifySponsorRefundDue({ eventId: order.event_id, orderId: order.id, company: order.company, spotName: order.spot_name, paymentId: order.stripe_payment_intent_id });
      throw error;
    }
    await mark(sb, order.id, { refunded_at: now(), refunded_minor: order.amount_minor });
  }
  return tell(sb, order, baseUrl);
}

// The payment came in: the spot becomes theirs, or the money goes back. Every step can run twice.
export async function settleSponsorship(session, { channel, confirm, base }) {
  const sb = adminClient();
  const found = isId(session.metadata.sponsorshipId) ? await orderBy(sb, "id", session.metadata.sponsorshipId) : null;
  if (!found || !(await confirm(session, channel, { projectId: found.project_id }))) return null;
  const intent = idOf(session.payment_intent);
  const outcome = await call(sb, "book_sponsorship", {
    p_order: found.id, p_session: session.id, p_intent: intent, p_account: channel.stripeAccount || null, p_channel: channel.kind, p_amount_minor: session.amount_total, p_currency: session.currency,
  });
  if (outcome === "missing") return null;
  if (outcome === "other") {
    await returnPayment(intent, channel, { kind: "sponsorship", sponsorshipId: found.id });
    return { returned: true };
  }
  let order = await orderBy(sb, "id", found.id);
  if (outcome === "full") {
    await sendBack(sb, order, base);
    return { returned: true };
  }
  if (order.told_at || order.status !== "paid") return { already: true };

  // A refund made in Stripe before this message arrived found no sponsor to take out, so ask Stripe before saying it's booked.
  const { stripe, options } = stripeForChannel(channel);
  const payment = await stripe.paymentIntents.retrieve(intent, { expand: ["latest_charge"] }, options);
  if (payment.latest_charge?.amount_refunded > 0) {
    await noteSponsorRefund(intent, payment.latest_charge.amount_refunded);
    order = await orderBy(sb, "id", found.id);
    if (order.status !== "paid") return { refunded: true };
  }
  await notifySponsorPaid({ eventId: order.event_id, orderId: order.id, company: order.company, spotName: order.spot_name, amount: priceOf(order) });
  await tell(sb, order, base);
  return { booked: true };
}

// Records how much of a payment has gone back so far, wherever the refund was made. True when it was a sponsorship and something changed.
export async function noteSponsorRefund(intent, refundedMinor) {
  const sb = adminClient();
  const result = await call(sb, "refund_sponsorship", { p_intent: intent, p_refunded_minor: refundedMinor });
  if (result === "freed") {
    const order = await orderBy(sb, "stripe_payment_intent_id", intent);
    const event = await eventById(sb, order.event_id);
    const name = event?.name || "the event";
    await send(order, "refunded", {
      organizer: await organizerName(sb, order.project_id, event), subject: `Your sponsorship of ${name} was refunded`,
      body: p(`${priceOf(order)} for ${order.spot_name || "the sponsorship"} is on its way back to you. It can take a few days to show.`) + p(`${order.company} is no longer a sponsor of ${name}.`),
    });
  }
  return result === "freed" || result === "part";
}

// The Refund button in the dashboard: everything that hasn't gone back yet, then the spot opens again.
export async function refundSponsorship(id) {
  const order = await orderBy(adminClient(), "id", id);
  if (order?.status !== "paid") return { error: "This sponsorship isn't paid any more, so there's nothing to refund.", status: 409 };
  try {
    await returnPayment(order.stripe_payment_intent_id, channelOf(order), { kind: "sponsorship", sponsorshipId: order.id });
  } catch (error) {
    console.error("[sponsorship.refund]", order.id, error);
    return { error: "Stripe couldn't send the money back. Check the payment in Stripe, then try again.", status: 502 };
  }
  await noteSponsorRefund(order.stripe_payment_intent_id, order.amount_minor);
  return { refunded: true };
}

// A cardholder disputes a sponsorship. The team is told each time it moves; when the whole payment is lost, the spot opens again.
export async function noteSponsorDispute(dispute) {
  const sb = adminClient();
  const intent = idOf(dispute.payment_intent);
  const order = intent ? await orderBy(sb, "stripe_payment_intent_id", intent) : null;
  if (!order) return false;
  const status = disputeStatus(dispute.status);
  if (status === "Lost" && dispute.amount >= order.amount_minor - order.refunded_minor) await call(sb, "refund_sponsorship", { p_intent: intent, p_refunded_minor: order.amount_minor });
  await notifySponsorDisputed({ eventId: order.event_id, orderId: order.id, company: order.company, spotName: order.spot_name, disputeId: dispute.id, status });
  return true;
}

// The background job: emails that couldn't be sent, and money Stripe refused to return the first time.
export async function finishSponsorships({ request = null } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const baseUrl = guestBaseUrl(request);
  const waiting = await rows(
    sb.from("sponsorship_orders").select(COLUMNS).in("status", ["paid", "returned"]).is("told_at", null).gte("created_at", new Date(Date.now() - 30 * DAY).toISOString()).lte("updated_at", new Date(Date.now() - 2 * 60_000).toISOString())
      .order("created_at", { ascending: false }).limit(20),
    "sponsorships",
  );
  const counts = { finished: 0, failed: 0 };
  for (const order of waiting) {
    const owed = order.status === "returned" && !order.refunded_at;
    // An address that has refused our email for three days isn't tried again.
    if (!owed && Date.parse(order.created_at) < Date.now() - 3 * DAY) continue;
    const ok = await (order.status === "returned" ? sendBack(sb, order, baseUrl) : tell(sb, order, baseUrl)).catch((error) => {
      console.error("[sponsorship.finish]", order.id, error);
      return false;
    });
    counts[ok ? "finished" : "failed"] += 1;
  }
  return counts;
}
