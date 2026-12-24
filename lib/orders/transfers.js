import { toMinorUnits } from "@geiger/pay";

import { sendSuiteEmail } from "@/lib/email/client";
import { eventCurrency } from "@/lib/events/currencies";
import { getSaleEvent } from "@/lib/events/sale_event";
import { renameTerms, transferTerms } from "@/lib/orders/buyer_terms";
import { openCheckout } from "@/lib/pay/open_checkout";
import { saleChannel } from "@/lib/pay/server";
import { emailPattern } from "@/lib/portal/email_pattern";
import { emailShell, escapeHtml as esc, paragraph } from "@/lib/sourcing/email";
import { adminClient } from "@/lib/supabase/admin";

// Handing an order to someone else. The order gets a new id, so the ticket code the old holder has stops working.

const table = () => adminClient().from("ticket_transfers");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLUMNS = "id, event_id, project_id, buyer_name, buyer_email, ticket_name, quantity, total, refunded_total, status, cancelled_at, metadata";
const fail = (error, status = 400) => ({ error, status });

// The member's own order with its event, or null.
export async function memberOrder(email, orderId, extraColumns = "") {
  const { data: order, error } = await adminClient()
    .from("event_orders")
    .select(extraColumns ? `${COLUMNS}, ${extraColumns}` : COLUMNS)
    .eq("id", orderId)
    .ilike("buyer_email", emailPattern(email))
    .maybeSingle();
  if (error) throw new Error(`Load order: ${error.message}`);
  if (!order) return null;
  const event = await getSaleEvent(order.event_id);
  return event ? { order, event } : null;
}

async function openTransfer(orderId) {
  const { data, error } = await table().select("*").eq("order_id", orderId).in("status", ["Awaiting payment", "Pending"]).maybeSingle();
  if (error) throw new Error(`Load transfer: ${error.message}`);
  return data;
}

// What the portal shows on an order: may it be transferred, for how much, and is one already under way.
export async function transferOptions(email, orderId) {
  const found = await memberOrder(email, orderId);
  if (!found) return null;
  const terms = transferTerms(found.event, found.order);
  const open = await openTransfer(orderId);
  return {
    transfer: { ...terms, currency: eventCurrency(found.event) },
    rename: renameTerms(found.event, found.order),
    open: open ? { id: open.id, status: open.status, toName: open.to_name, toEmail: open.to_email } : null,
  };
}

async function tell(to, { subject, heading, lines, cta = null, key }) {
  const res = await sendSuiteEmail({
    template: "events.ticket_transfer",
    to,
    subject,
    html: emailShell({ eyebrow: "Geiger Events · Ticket transfer", heading, body: lines.map((l) => paragraph(esc(l))).join(""), cta, footer: "Sent by Geiger Events on behalf of the event organiser." }),
    idempotencyKey: key,
  });
  if (!res?.ok) console.error("[transfers.email]", key, res?.error || "not sent");
}

const REFUSED = {
  not_open: "This transfer has already been dealt with.",
  closed: "This order was cancelled or refunded, so it can't be transferred.",
  checked_in: "This ticket has already been used at the door, so it can't be transferred.",
};

// Makes the transfer real and tells both people.
export async function completeTransfer(id, { actor = "", base = "" } = {}) {
  const { data, error } = await adminClient().rpc("complete_transfer", { p_id: id, p_actor: actor });
  if (error) throw new Error(`Complete transfer: ${error.message}`);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.ok) return fail(REFUSED[row?.reason] || "This transfer couldn't be completed.", 409);

  const { data: transfer } = await table().select("*, event:events(id, name)").eq("id", id).single();
  if (transfer) {
    const name = transfer.event?.name || "the event";
    const from = transfer.from_name || transfer.from_email;
    await tell(transfer.to_email, {
      subject: `Your ticket for ${name}`,
      heading: `${from} sent you a ticket`,
      lines: [`Hi ${transfer.to_name || "there"},`, `${from} has transferred their order for ${name} to you. Sign in with this email address to see your ticket and its code.`],
      cta: base ? { url: `${base}/login`, label: "See your ticket" } : null,
      key: `transfer:${id}:to`,
    });
    await tell(transfer.from_email, {
      subject: `You transferred your ticket for ${name}`,
      heading: "Your ticket has a new holder",
      lines: [`Your order for ${name} now belongs to ${transfer.to_name || transfer.to_email}. The ticket code you had no longer works.`],
      key: `transfer:${id}:from`,
    });
  }
  return { ok: true, orderId: row.new_order_id, status: "Completed" };
}

// A buyer starts a transfer: done at once, sent to the organiser, or on to Stripe for the fee.
export async function startTransfer({ member, orderId, toName, toEmail, base, returnUrl }) {
  const email = String(toEmail || "").trim().toLowerCase();
  const name = String(toName || "").trim().slice(0, 200);
  if (!name || !EMAIL.test(email)) return fail("Enter the new holder's name and email address.");
  if (email === String(member.email).toLowerCase()) return fail("Enter someone else's email address.");
  const found = await memberOrder(member.email, orderId);
  if (!found) return fail("Order not found.", 404);
  const { order, event } = found;
  const terms = transferTerms(event, order);
  if (!terms.allowed) return fail(terms.reason, 409);

  const { data: unpaid, error: planError } = await adminClient().from("order_installments").select("id").eq("order_id", order.id).in("status", ["scheduled", "charging", "failed"]).limit(1);
  if (planError) throw new Error(`Load payment plan: ${planError.message}`);
  if (unpaid.length) return fail("Finish the payment plan on this order before you transfer it.", 409);

  let open = await openTransfer(order.id);
  if (open?.status === "Pending") return fail("This order already has a transfer waiting for the organiser.", 409);
  const currency = eventCurrency(event);
  const row = { to_name: name, to_email: email, fee: terms.fee, currency, status: terms.fee > 0 ? "Awaiting payment" : "Pending" };
  const saved = open
    ? await table().update(row).eq("id", open.id).eq("status", "Awaiting payment").select("*").single()
    : await table().insert({ ...row, order_id: order.id, event_id: event.id, project_id: order.project_id, from_name: order.buyer_name, from_email: order.buyer_email }).select("*").single();
  if (saved.error) {
    if (saved.error.code === "23505") return fail("This order already has a transfer under way.", 409);
    throw new Error(`Save transfer: ${saved.error.message}`);
  }
  open = saved.data;

  if (terms.fee > 0) {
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
  return terms.approval ? { status: "Pending" } : completeTransfer(open.id, { actor: member.email, base });
}

// The fee was paid: finish, or pass it to the organiser.
export async function settleTransferFee(session, { channel, confirm, base }) {
  const { data: row, error } = await table().select("*").eq("id", session.metadata.transferId).maybeSingle();
  if (error) throw new Error(`Load transfer: ${error.message}`);
  if (!row || !(await confirm(session, channel, { projectId: row.project_id }))) return null;
  if (row.status !== "Awaiting payment") return { already: true };
  const event = await getSaleEvent(row.event_id);
  const { data: order } = await adminClient().from("event_orders").select(COLUMNS).eq("id", row.order_id).maybeSingle();
  if (event && order && transferTerms(event, order).approval) {
    const { error: saveError } = await table().update({ status: "Pending" }).eq("id", row.id).eq("status", "Awaiting payment");
    if (saveError) throw new Error(`Save transfer: ${saveError.message}`);
    return { pending: true };
  }
  const done = await completeTransfer(row.id, { actor: row.from_email, base });
  if (done.error) console.error(`[transfers.settle] fee ${session.id} was paid but the transfer didn't go through: ${done.error}`);
  return done;
}

// The organiser's answer to a waiting transfer.
export async function decideTransfer(id, { approve, actor, base }) {
  if (approve) return completeTransfer(id, { actor, base });
  const { data, error } = await table()
    .update({ status: "Declined", decided_by: actor, decided_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "Pending")
    .select("*, event:events(name)");
  if (error) throw new Error(`Decline transfer: ${error.message}`);
  if (!data.length) return fail(REFUSED.not_open, 409);
  const [row] = data;
  await tell(row.from_email, {
    subject: `Your ticket transfer for ${row.event?.name || "your event"} was declined`,
    heading: "The organiser declined your transfer",
    lines: [`Your ticket is still yours and works as before.${Number(row.fee) > 0 ? " Please contact the organiser about the transfer fee you paid." : ""}`],
    key: `transfer:${id}:declined`,
  });
  return { ok: true, status: "Declined" };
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
