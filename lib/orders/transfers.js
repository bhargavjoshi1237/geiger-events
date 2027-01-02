import { toMinorUnits } from "@geiger/pay";

import { sendSuiteEmail } from "@/lib/email/client";
import { eventCurrency } from "@/lib/events/currencies";
import { anyBlocked } from "@/lib/events/page_access/blocked";
import { getSaleEvent } from "@/lib/events/sale_event";
import { safeZone } from "@/lib/meetings/time";
import { underLimit } from "@/lib/net/public_limit";
import { offerEndsAt, offerStatus, payerOf, renameTerms, transferTerms } from "@/lib/orders/buyer_terms";
import { buyerPlan } from "@/lib/orders/plans";
import { openCheckout } from "@/lib/pay/open_checkout";
import { returnPayment } from "@/lib/pay/return_payment";
import { saleChannel } from "@/lib/pay/server";
import { emailPattern } from "@/lib/portal/email_pattern";
import { getOrderPublic } from "@/lib/portal/reads";
import { randomToken, sha256 } from "@/lib/portal/session";
import { emailShell, escapeHtml as esc, paragraph } from "@/lib/sourcing/email";
import { adminClient } from "@/lib/supabase/admin";

// Handing an order to someone else: the holder offers it, the new holder accepts from their email or account, and only then does it move.
// The order gets a new id on the way, so the ticket code the old holder has stops working.

const table = () => adminClient().from("ticket_transfers");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLUMNS = "id, event_id, project_id, buyer_name, buyer_email, ticket_name, quantity, total, refunded_total, status, cancelled_at, metadata";
const OPEN = ["Awaiting payment", "Offered", "Pending"];
const fail = (error, status = 400) => ({ error, status });
const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
const idOf = (value) => (typeof value === "string" ? value : value?.id || null);

// The member's own order with its event, or null. `paid_total` is what has been paid so far on a payment plan.
export async function memberOrder(email, orderId, extraColumns = "") {
  const { data: order, error } = await adminClient()
    .from("event_orders")
    .select(extraColumns ? `${COLUMNS}, ${extraColumns}` : COLUMNS)
    .eq("id", orderId)
    .ilike("buyer_email", emailPattern(email))
    .maybeSingle();
  if (error) throw new Error(`Load order: ${error.message}`);
  if (!order) return null;
  const plan = order.metadata?.plan ? await buyerPlan(orderId) : null;
  if (plan) order.paid_total = plan.paid;
  const event = await getSaleEvent(order.event_id);
  return event ? { order, event } : null;
}

async function openTransfer(orderId) {
  const { data, error } = await table().select("*").eq("order_id", orderId).in("status", OPEN).maybeSingle();
  if (error) throw new Error(`Load transfer: ${error.message}`);
  return data;
}

// What the portal shows on an order: may it be transferred, for how much, is one under way, and how its payment plan stands.
export async function transferOptions(email, orderId) {
  const found = await memberOrder(email, orderId);
  if (!found) return null;
  const { order, event } = found;
  const paidByMe = same(payerOf(order), email);
  const [open, plan] = await Promise.all([openTransfer(orderId), paidByMe && order.metadata?.plan ? buyerPlan(orderId) : null]);
  const live = open && offerStatus(open) !== "Expired";
  return {
    transfer: { ...transferTerms(event, order), currency: eventCurrency(event) },
    rename: renameTerms(event, order),
    open: live ? { status: open.status, toName: open.to_name, toEmail: open.to_email, expiresAt: open.expires_at, timezone: event.timezone || "" } : null,
    paidByMe,
    plan,
  };
}

async function tell(to, { subject, heading, lines, extra = "", cta = null, key }) {
  const res = await sendSuiteEmail({
    template: "events.ticket_transfer",
    to,
    subject,
    html: emailShell({ eyebrow: "Geiger Events · Ticket transfer", heading, body: lines.filter(Boolean).map((l) => paragraph(esc(l))).join("") + extra, cta, footer: "Sent by Geiger Events on behalf of the event organiser." }),
    idempotencyKey: key,
  });
  if (!res?.ok) console.error("[transfers.email]", key, res?.error || "not sent");
  return Boolean(res?.ok);
}

const REFUSED = {
  not_open: "This transfer has already been dealt with.",
  expired: "This offer has expired, so the ticket stays with the person who sent it.",
  closed: "This order was cancelled or refunded, so it can't be transferred.",
  checked_in: "This ticket has already been used at the door, so it can't be transferred.",
};

const feeBack = (row) => (row.fee_intent_id ? "The transfer fee you paid is on its way back to your card." : "");

const returnTransferFee = (intent, channel, transferId) => returnPayment(intent, channel, { kind: "transfer", transferId });

// The fee of a transfer that didn't happen goes back. When Stripe refuses, closeTransfers tries again later.
async function returnFee(row) {
  if (!row.fee_intent_id || row.fee_refunded_at) return;
  try {
    await returnTransferFee(row.fee_intent_id, { kind: row.fee_channel, stripeAccount: row.fee_account }, row.id);
    const { error } = await table().update({ fee_refunded_at: new Date().toISOString() }).eq("id", row.id);
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error("[transfers.fee]", row.id, e);
  }
}

// Ends an open transfer without moving the ticket. Null when it was already over.
async function closeTransfer(id, { status, from, by }) {
  const { data, error } = await table()
    .update({ status, decided_by: by, decided_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", from)
    .select("*, event:events(name)");
  if (error) throw new Error(`Close transfer: ${error.message}`);
  if (data[0]) await returnFee(data[0]);
  return data[0] || null;
}

// Moves the ticket and tells both people. The new holder's email carries the new code.
async function completeTransfer(id, { actor = "", base = "" } = {}) {
  const { data, error } = await adminClient().rpc("complete_transfer", { p_id: id, p_actor: actor });
  if (error) throw new Error(`Complete transfer: ${error.message}`);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.ok) return fail(REFUSED[row?.reason] || "This transfer couldn't be completed.", 409);

  const { data: transfer } = await table().select("*, event:events(name)").eq("id", id).single();
  if (transfer) {
    const name = transfer.event?.name || "the event";
    const from = transfer.from_name || transfer.from_email;
    const code = `<div style="margin:0 0 14px"><img src="${esc(`${base}/api/checkout/ticket/${row.new_order_id}/qr`)}" width="220" height="220" alt="Your ticket code" style="display:block;border:1px solid #e5e7eb;border-radius:8px"></div>`;
    await Promise.all([
      tell(transfer.to_email, {
        subject: `Your ticket for ${name}`,
        heading: "This ticket is yours now",
        lines: [`Hi ${transfer.to_name || "there"},`, `${from} has transferred their ticket for ${name} to you. Show it at the door.`],
        extra: code,
        cta: { url: `${base}/login?email=${encodeURIComponent(transfer.to_email)}`, label: "See it in your account" },
        key: `transfer:${id}:to`,
      }),
      tell(transfer.from_email, {
        subject: `You transferred your ticket for ${name}`,
        heading: "Your ticket has a new holder",
        lines: [`Your order for ${name} now belongs to ${transfer.to_name || transfer.to_email}. The ticket code you had no longer works.`],
        key: `transfer:${id}:from`,
      }),
    ]);
  }
  return { ok: true, orderId: row.new_order_id, status: "Completed" };
}

// Gives the new holder a fresh link by email. An earlier link stops working.
async function sendOffer(row, event, base) {
  const { token, tokenHash } = randomToken();
  const ends = offerEndsAt(event);
  const { data, error } = await table()
    .update({ status: "Offered", token_hash: tokenHash, expires_at: ends.toISOString() })
    .eq("id", row.id)
    .in("status", ["Awaiting payment", "Offered"])
    .select("*")
    .maybeSingle();
  if (error) throw new Error(`Save offer: ${error.message}`);
  if (!data) return fail(REFUSED.not_open, 409);
  const until = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeStyle: "short", timeZone: safeZone(event.timezone) }).format(ends);
  const from = data.from_name || data.from_email;
  const emailed = await tell(data.to_email, {
    subject: `${from} wants to give you a ticket for ${event.name}`,
    heading: `${from} is sending you a ticket`,
    lines: [`Hi ${data.to_name || "there"},`, `${from} wants to transfer their ticket for ${event.name} to you. It costs you nothing.`, `Accept it by ${until} (${safeZone(event.timezone)}). After that the ticket stays with ${from}.`],
    cta: { url: `${base}/members/transfer/${token}`, label: "See the ticket" },
    key: `transfer:${row.id}:offer:${tokenHash.slice(0, 12)}`,
  });
  return { status: "Offered", emailed };
}

// The holder starts a transfer: the offer goes out at once, or after they've paid the organiser's fee.
export async function startTransfer({ member, orderId, toName, toEmail, base, returnUrl }) {
  const email = String(toEmail || "").trim().toLowerCase();
  const name = String(toName || "").trim().slice(0, 200);
  if (!name || email.length > 254 || !EMAIL.test(email)) return fail("Enter the new holder's name and email address.");
  if (same(email, member.email)) return fail("Enter someone else's email address.");
  const found = await memberOrder(member.email, orderId);
  if (!found) return fail("Order not found.", 404);
  const { order, event } = found;
  const terms = transferTerms(event, order);
  if (!terms.allowed) return fail(terms.reason, 409);

  const { data: unpaid, error: planError } = await adminClient().from("order_installments").select("id").eq("order_id", order.id).in("status", ["scheduled", "charging", "failed"]).limit(1);
  if (planError) throw new Error(`Load payment plan: ${planError.message}`);
  if (unpaid.length) return fail("Finish the payment plan on this order before you transfer it.", 409);
  if (!(await underLimit(adminClient(), `transfer-offer:${member.id}`, 10, 3600))) return fail("You've sent several offers in the last hour. Please try again later.", 429);
  // After the limit, so nobody can test a list of addresses.
  if (await anyBlocked(order.project_id, [email])) return fail("This ticket can't be transferred to that person. Contact the organiser.", 403);

  let open = await openTransfer(order.id);
  if (open && offerStatus(open) === "Expired") {
    await closeTransfer(open.id, { status: "Expired", from: ["Offered"], by: "" });
    open = null;
  }
  if (open && open.status !== "Awaiting payment") return fail("This order already has a transfer under way. Cancel that one first.", 409);
  const currency = eventCurrency(event);
  const paid = Boolean(open?.fee_intent_id);
  const row = { to_name: name, to_email: email, ...(paid ? {} : { fee: terms.fee, currency }) };
  const saved = open
    ? await table().update(row).eq("id", open.id).eq("status", "Awaiting payment").select("*").single()
    : await table().insert({ ...row, status: "Awaiting payment", order_id: order.id, event_id: event.id, project_id: order.project_id, from_name: order.buyer_name, from_email: order.buyer_email }).select("*").single();
  if (saved.error) {
    if (saved.error.code === "23505") return fail("This order already has a transfer under way.", 409);
    throw new Error(`Save transfer: ${saved.error.message}`);
  }
  open = saved.data;
  if (paid || !(terms.fee > 0)) return sendOffer(open, event, base);

  const route = await saleChannel(order.project_id, "the transfer fee can't be paid online yet");
  if (route.error) return route;
  const url = await openCheckout({
    channel: route.channel,
    projectId: order.project_id,
    reference: event.id,
    items: [{ name: `Transfer fee: ${event.name}`.slice(0, 250), amount: toMinorUnits(terms.fee, currency), quantity: 1 }],
    currency,
    successUrl: returnUrl,
    cancelUrl: returnUrl,
    email: member.email,
    metadata: { kind: "transfer", transferId: open.id, eventId: event.id },
  });
  return { url };
}

// The fee was paid: the offer goes out. A payment for a transfer that is over, or a second one, goes straight back.
export async function settleTransferFee(session, { channel, confirm, base }) {
  const { data: row, error } = await table().select("*").eq("id", session.metadata.transferId).maybeSingle();
  if (error) throw new Error(`Load transfer: ${error.message}`);
  if (!row || !(await confirm(session, channel, { projectId: row.project_id }))) return null;
  const intent = idOf(session.payment_intent);
  const giveBack = async () => {
    await returnTransferFee(intent, channel, row.id);
    return { returned: true };
  };
  if (row.fee_intent_id && row.fee_intent_id !== intent) return giveBack();
  if (row.status !== "Awaiting payment") return row.fee_intent_id ? { already: true } : giveBack();
  const { data: noted, error: noteError } = await table()
    .update({ fee_intent_id: intent, fee_channel: channel.kind, fee_account: channel.stripeAccount || null })
    .eq("id", row.id)
    .eq("status", "Awaiting payment")
    .select("*")
    .maybeSingle();
  if (noteError) throw new Error(`Save transfer fee: ${noteError.message}`);
  if (!noted) return giveBack();
  const event = await getSaleEvent(row.event_id);
  if (!event) throw new Error(`Transfer ${row.id} has no event`);
  return sendOffer(noted, event, base);
}

// The holder emails the offer again, or takes it back.
export async function resendOffer({ member, orderId, base }) {
  const found = await memberOrder(member.email, orderId);
  const open = found && (await openTransfer(orderId));
  if (!open || offerStatus(open) !== "Offered") return fail("There's no open offer to send again.", 409);
  if (!(await underLimit(adminClient(), `transfer-resend:${open.id}`, 3, 3600))) return fail("You've sent this offer a few times already. Please wait an hour.", 429);
  return sendOffer(open, found.event, base);
}

export async function cancelTransfer({ member, orderId }) {
  const found = await memberOrder(member.email, orderId);
  const open = found && (await openTransfer(orderId));
  const row = open && (await closeTransfer(open.id, { status: "Cancelled", from: OPEN, by: member.email }));
  if (!row) return fail("There's no open transfer on this order.", 409);
  if (open.status !== "Awaiting payment") {
    const name = row.event?.name || "the event";
    await tell(row.to_email, {
      subject: `The ticket for ${name} is no longer on offer`,
      heading: `${row.from_name || row.from_email} took the ticket back`,
      lines: [`The ticket for ${name} that was offered to you has been taken back, so the link we sent you no longer works. You don't need to do anything.`],
      key: `transfer:${row.id}:cancelled`,
    });
  }
  return { status: "Cancelled", feeReturned: Boolean(row.fee_intent_id) };
}

// Offers waiting for this person, for their account.
export async function listOffers(email) {
  const { data, error } = await table()
    .select("id, status, from_name, from_email, expires_at, event:events(name, event_date, event_time), order:event_orders(ticket_name, quantity)")
    .ilike("to_email", emailPattern(email))
    .in("status", ["Offered", "Pending"])
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(`Load offers: ${error.message}`);
  return data
    .filter((row) => row.order && offerStatus(row) !== "Expired")
    .map((row) => ({
      id: row.id,
      status: row.status,
      from: row.from_name || row.from_email,
      expiresAt: row.expires_at,
      eventName: row.event?.name || "Event",
      eventDate: row.event?.event_date || "",
      eventTime: row.event?.event_time || "",
      ticket: row.order.ticket_name || "Admission",
      quantity: row.order.quantity || 1,
    }));
}

// The offer behind an emailed link, as its page shows it. Null when the link was never valid or a newer one replaced it.
export async function offerByToken(token) {
  const { data: row, error } = await table().select("*").eq("token_hash", sha256(token)).maybeSingle();
  if (error) throw new Error(`Load offer: ${error.message}`);
  if (!row) return null;
  const order = row.order_id ? await getOrderPublic(row.order_id) : null;
  if (row.order_id && !order) throw new Error(`Load the order of offer ${row.id}`);
  const status = offerStatus(row);
  return {
    status: status === "Offered" && (!order || ["cancelled", "refunded"].includes(order.status)) ? "Closed" : status,
    // The organiser can only say no after the new holder has said yes.
    declinedBy: row.accepted_at ? "organiser" : "holder",
    from: row.from_name || row.from_email,
    toEmail: row.to_email,
    expiresAt: row.expires_at,
    event: order ? { name: order.eventName, date: order.eventDate, time: order.eventTime, timezone: order.timezone, place: [order.venue, order.city].filter(Boolean).join(", "), coverUrl: order.coverUrl } : null,
    ticket: order ? { name: order.ticket || "Admission", quantity: order.quantity, seatLabel: order.seatLabel || "" } : null,
  };
}

// The new holder's answer, from the emailed link (`token`) or their own account (`id` and `member`).
export async function answerOffer({ token = "", id = "", member = null, accept, base }) {
  const query = table().select("*");
  const { data: row, error } = await (token ? query.eq("token_hash", sha256(token)) : query.eq("id", id).ilike("to_email", emailPattern(member?.email || ""))).maybeSingle();
  if (error) throw new Error(`Load offer: ${error.message}`);
  if (!row) return fail("This offer isn't valid.", 404);
  const status = offerStatus(row);
  if (status !== "Offered") return fail(status === "Expired" ? REFUSED.expired : REFUSED.not_open, 409);

  if (!accept) {
    const closed = await closeTransfer(row.id, { status: "Declined", from: ["Offered"], by: row.to_email });
    if (!closed) return fail(REFUSED.not_open, 409);
    const name = closed.event?.name || "your event";
    await tell(row.from_email, {
      subject: `${row.to_name || row.to_email} declined your ticket for ${name}`,
      heading: "Your ticket is still yours",
      lines: [`${row.to_name || row.to_email} didn't take your ticket for ${name}. It works as before.`, feeBack(closed)],
      key: `transfer:${row.id}:refused`,
    });
    return { status: "Declined" };
  }

  const [event, { data: order, error: orderError }] = await Promise.all([getSaleEvent(row.event_id), adminClient().from("event_orders").select(COLUMNS).eq("id", row.order_id).maybeSingle()]);
  if (orderError) throw new Error(`Load order: ${orderError.message}`);
  if (!event || !order) return fail(REFUSED.closed, 409);
  const terms = transferTerms(event, order);
  if (!terms.allowed) return fail(terms.reason, 409);
  if (await anyBlocked(row.project_id, [row.to_email])) return fail("This email address can't take this ticket. Contact the organiser.", 403);
  if (terms.approval) {
    const { data: accepted, error: saveError } = await table().update({ accepted_at: new Date().toISOString(), status: "Pending" }).eq("id", row.id).eq("status", "Offered").select("id");
    if (saveError) throw new Error(`Save answer: ${saveError.message}`);
    return accepted.length ? { status: "Pending" } : fail(REFUSED.not_open, 409);
  }
  const done = await completeTransfer(row.id, { actor: row.to_email, base });
  return done.error ? done : { status: done.status };
}

// The organiser's answer to an accepted transfer.
export async function decideTransfer(id, { approve, actor, base }) {
  const { data: current, error } = await table().select("status").eq("id", id).maybeSingle();
  if (error) throw new Error(`Load transfer: ${error.message}`);
  if (current?.status !== "Pending") return fail(REFUSED.not_open, 409);
  if (approve) return completeTransfer(id, { actor, base });
  const row = await closeTransfer(id, { status: "Declined", from: ["Pending"], by: actor });
  if (!row) return fail(REFUSED.not_open, 409);
  const name = row.event?.name || "your event";
  await Promise.all([
    tell(row.from_email, {
      subject: `Your ticket transfer for ${name} was declined`,
      heading: "The organiser declined your transfer",
      lines: ["Your ticket is still yours and works as before.", feeBack(row)],
      key: `transfer:${id}:declined`,
    }),
    tell(row.to_email, {
      subject: `The ticket transfer for ${name} was declined`,
      heading: "The organiser declined this transfer",
      lines: [`The ticket for ${name} stays with ${row.from_name || row.from_email}. You don't need to do anything.`],
      key: `transfer:${id}:declined-to`,
    }),
  ]);
  return { ok: true, status: "Declined" };
}

// The background job: ends offers nobody accepted in time, and sends back fees Stripe refused to return earlier.
export async function closeTransfers() {
  const { data: late, error } = await table().select("id").eq("status", "Offered").lte("expires_at", new Date().toISOString()).order("expires_at").limit(50);
  if (error) return { ok: false, error: error.message };
  let expired = 0;
  for (const { id } of late) {
    const row = await closeTransfer(id, { status: "Expired", from: ["Offered"], by: "" });
    if (!row) continue;
    expired += 1;
    const name = row.event?.name || "your event";
    await tell(row.from_email, {
      subject: `Your ticket for ${name} wasn't accepted in time`,
      heading: "Your ticket is still yours",
      lines: [`${row.to_name || row.to_email} didn't accept your ticket for ${name} in time. It works as before, and you can offer it again.`, feeBack(row)],
      key: `transfer:${id}:expired`,
    });
  }
  const { data: owed, error: owedError } = await table()
    .select("*")
    .in("status", ["Declined", "Cancelled", "Expired"])
    .not("fee_intent_id", "is", null)
    .is("fee_refunded_at", null)
    .gte("decided_at", new Date(Date.now() - 30 * 86_400_000).toISOString())
    .limit(20);
  if (owedError) return { ok: false, error: owedError.message };
  for (const row of owed) await returnFee(row);
  return { ok: true, expired, fees: owed.length };
}

export async function renameOrder({ member, orderId, name }) {
  const clean = String(name || "").trim().slice(0, 200);
  if (!clean) return fail("Enter a name.");
  const found = await memberOrder(member.email, orderId);
  if (!found) return fail("Order not found.", 404);
  const terms = renameTerms(found.event, found.order);
  if (!terms.allowed) return fail(terms.reason, 409);
  const sb = adminClient();
  const { error } = await sb.from("event_orders").update({ buyer_name: clean }).eq("id", orderId);
  if (error) throw new Error(`Rename order: ${error.message}`);
  await sb.from("order_events").insert({ order_id: orderId, project_id: found.order.project_id, type: "edited", summary: `Name changed from ${found.order.buyer_name || "blank"} to ${clean}`, actor: member.email });
  return { ok: true };
}
