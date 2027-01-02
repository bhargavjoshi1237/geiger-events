import { formatMoney, fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { HELD_SESSION_MS } from "@/lib/checkout/channel";
import { SUITE_ORIGIN } from "@/lib/desktop/config";
import { sendSuiteEmail } from "@/lib/email/client";
import { afterRefusal, owed, planProgress } from "@/lib/orders/plan_rules";
import { openCheckout } from "@/lib/pay/open_checkout";
import { returnPayment } from "@/lib/pay/return_payment";
import { saleChannel, stripeForChannel } from "@/lib/pay/server";
import { emailShell, escapeHtml as esc, paragraph } from "@/lib/sourcing/email";
import { adminClient } from "@/lib/supabase/admin";

// Payment plans: the deposit is taken at checkout, and a background job charges the rest to the same card when it's due.

const table = () => adminClient().from("order_installments");
const idOf = (value) => (typeof value === "string" ? value : value?.id || null);

// Saves the schedule of a booked order. Safe to call again: payments already saved are left alone.
export async function openPlan({ orderId, eventId, plan, currency, session, channel }) {
  const { count, error: readError } = await table().select("id", { count: "exact", head: true }).eq("order_id", orderId);
  if (readError) throw new Error(`Load payment plan: ${readError.message}`);
  if (count >= plan.installments.length + 1) return;

  const { stripe, options } = stripeForChannel(channel);
  const intent = await stripe.paymentIntents.retrieve(idOf(session.payment_intent), {}, options);
  const { data: event, error: eventError } = await adminClient().from("events").select("project_id").eq("id", eventId).single();
  if (eventError) throw new Error(`Load event: ${eventError.message}`);
  const now = new Date().toISOString();
  const shared = {
    order_id: orderId,
    event_id: eventId,
    project_id: event.project_id,
    currency,
    channel: channel.kind,
    stripe_account: channel.stripeAccount || null,
    customer_id: idOf(intent.customer),
    payment_method_id: idOf(intent.payment_method),
  };
  const rows = [
    { ...shared, seq: 0, amount: plan.deposit, due_at: now, status: "paid", paid_at: now, payment_intent_id: intent.id },
    ...plan.installments.map((part, i) => ({ ...shared, seq: i + 1, amount: part.amount, due_at: part.dueAt, status: "scheduled", paid_at: null, payment_intent_id: null })),
  ];
  const { error } = await table().upsert(rows, { onConflict: "order_id,seq", ignoreDuplicates: true });
  if (error) throw new Error(`Save payment plan: ${error.message}`);
  // The order shows its plan next to its totals.
  const { data: order } = await adminClient().from("event_orders").select("metadata").eq("id", orderId).maybeSingle();
  if (order && !order.metadata?.plan) {
    const saved = await adminClient().from("event_orders").update({ metadata: { ...order.metadata, plan: { cadence: plan.cadence, lateFee: plan.lateFee, payments: rows.length } } }).eq("id", orderId);
    if (saved.error) console.error("[plans.open]", saved.error.message);
  }
}

const isClosed = (order) => Boolean(order.cancelled_at) || ["cancelled", "refunded"].includes(order.status);

async function orderOf(row) {
  const { data, error } = await adminClient()
    .from("event_orders")
    .select("id, buyer_name, buyer_email, metadata, status, cancelled_at, event:events(id, name, project_id)")
    .eq("id", row.order_id)
    .single();
  if (error) throw new Error(`Load order: ${error.message}`);
  return data;
}

async function tellBuyer(row, order, { failed }) {
  if (!order.buyer_email) return;
  const amount = formatMoney(owed(row), row.currency, "en-US");
  const name = order.event?.name || "your event";
  const url = `${SUITE_ORIGIN}${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/checkout/installment/${row.pay_token}`;
  await sendSuiteEmail({
    template: "events.installment_failed",
    to: order.buyer_email,
    subject: `We couldn't take your payment for ${name}`,
    html: emailShell({
      eyebrow: "Geiger Events · Payment plan",
      heading: "Your payment didn't go through",
      body:
        paragraph(`Hi ${esc(order.buyer_name || "there")},`) +
        paragraph(`We tried to take ${esc(amount)} for <strong>${esc(name)}</strong>, but your card was refused.`) +
        paragraph(failed ? "We won't try again by ourselves, so please pay it with the button below." : "We'll try again in a few days. You can also pay it now, with another card if you like."),
      cta: { url, label: `Pay ${amount}` },
      footer: "Sent by Geiger Events on behalf of the event organiser.",
    }),
    idempotencyKey: `installment:${row.id}:${row.attempts}`,
  });
}

// Saves a payment. False when its money isn't wanted: this payment was made another way, or the order has been closed.
async function markPaid(row, intentId) {
  const { data, error } = await table()
    .update({ status: "paid", paid_at: new Date().toISOString(), payment_intent_id: intentId, last_error: "", next_attempt_at: null, claimed_at: null })
    .eq("id", row.id)
    .in("status", ["scheduled", "charging", "failed"])
    .select("id");
  if (error) throw new Error(`Save payment: ${error.message}`);
  if (!data.length) {
    const { data: now, error: readError } = await table().select("payment_intent_id").eq("id", row.id).maybeSingle();
    if (readError) throw new Error(`Load payment: ${readError.message}`);
    return now?.payment_intent_id === intentId;
  }
  const { error: logError } = await adminClient().from("order_events").insert({
    order_id: row.order_id,
    project_id: row.project_id,
    type: "installment_paid",
    summary: `Payment ${row.seq + 1} of the plan paid`,
    amount: fromMinorUnits(owed(row), row.currency),
    actor: "",
  });
  if (logError) console.error("[plans.log]", logError.message);
  return true;
}

// Money that isn't wanted goes straight back, and the buyer hears why. Safe to repeat.
async function sendBack(row, { intentId, amount, channel }) {
  await returnPayment(intentId, channel, { kind: "installment", installmentId: row.id });
  const order = await orderOf(row);
  if (!order.buyer_email) return;
  const sum = esc(formatMoney(amount, row.currency, "en-US"));
  const name = order.event?.name || "your event";
  const why = isClosed(order) ? "This order was cancelled, so there was nothing left to pay." : "This payment had already been made, so you paid it twice.";
  await sendSuiteEmail({
    template: "events.installment_returned",
    to: order.buyer_email,
    subject: `We've sent back a payment for ${name}`,
    html: emailShell({
      eyebrow: "Geiger Events · Payment plan",
      heading: "We've sent your payment back",
      body:
        paragraph(`Hi ${esc(order.buyer_name || "there")},`) +
        paragraph(`${why} ${sum} for <strong>${esc(name)}</strong> has been refunded in full. It can take a few days to show on your account.`),
      footer: "Sent by Geiger Events on behalf of the event organiser.",
    }),
    idempotencyKey: `installment-back:${intentId}`,
  });
}

// A charge that went through in a run that stopped before saving it.
async function earlierCharge(row, { stripe, options }) {
  if (!row.customer_id) return null;
  const { data } = await stripe.paymentIntents.list({ customer: row.customer_id, limit: 100 }, options);
  return data.find((intent) => intent.status === "succeeded" && intent.metadata?.installmentId === row.id) || null;
}

// Charges the saved card. Resolves to { paid } or { refusal }; throws when Stripe didn't answer, so it's tried again as it was.
async function chargeCard(row, order, { stripe, options }) {
  const earlier = await earlierCharge(row, { stripe, options });
  if (earlier) return { paid: earlier };
  try {
    const intent = await stripe.paymentIntents.create(
      {
        amount: owed(row),
        currency: row.currency,
        customer: row.customer_id,
        payment_method: row.payment_method_id,
        off_session: true,
        confirm: true,
        description: `Payment ${row.seq + 1}: ${order.event?.name || "tickets"}`.slice(0, 250),
        metadata: { kind: "installment", orderId: row.order_id, installmentId: row.id, eventId: row.event_id },
      },
      { ...options, idempotencyKey: `installment-${row.id}-${row.attempts}` },
    );
    if (intent.status === "succeeded") return { paid: intent };
    // A bank that wants the buyer present gets the email link instead.
    await stripe.paymentIntents.cancel(intent.id, {}, options).catch(() => {});
    return { refusal: "The bank wants the buyer to confirm this payment." };
  } catch (error) {
    // Only the card or the request itself being refused counts.
    if (error?.type !== "StripeCardError" && error?.type !== "StripeInvalidRequestError") throw error;
    return { refusal: error.message };
  }
}

async function chargeOne(row) {
  const order = await orderOf(row);
  if (isClosed(order)) {
    await table().update({ status: "cancelled", claimed_at: null }).eq("id", row.id);
    return "cancelled";
  }
  const channel = { kind: row.channel, stripeAccount: row.stripe_account };
  const { paid, refusal } = await chargeCard(row, order, stripeForChannel(channel));
  if (paid) {
    // The order may have been closed, or this payment made from the email, while the card was being charged.
    const closed = isClosed(await orderOf(row));
    if (!closed && (await markPaid(row, paid.id))) return "paid";
    await sendBack(row, { intentId: paid.id, amount: paid.amount ?? owed(row), channel });
    if (closed) await table().update({ status: "cancelled", claimed_at: null }).eq("id", row.id).eq("status", "charging");
    return "cancelled";
  }
  const lateFee = toMinorUnits(Number(order.metadata?.plan?.lateFee) || 0, row.currency);
  const next = afterRefusal(row, { lateFee, message: refusal });
  const { data, error } = await table().update(next).eq("id", row.id).eq("status", "charging").select("id");
  if (error) throw new Error(`Save refusal: ${error.message}`);
  // Paid from the email in the meantime.
  if (!data.length) return "cancelled";
  await tellBuyer({ ...row, ...next }, order, { failed: next.status === "failed" });
  return "refused";
}

// The background job: charges every payment that is due.
export async function chargeInstallments() {
  const { data, error } = await adminClient().rpc("claim_installments", { p_limit: 20 });
  if (error) return { ok: false, error: error.message };
  const counts = { paid: 0, refused: 0, cancelled: 0, retry: 0 };
  for (const row of data || []) {
    try {
      counts[await chargeOne(row)] += 1;
    } catch (e) {
      // Left "charging"; the next claim picks it up with the same idempotency key.
      console.error("[plans.charge]", row.id, e);
      counts.retry += 1;
    }
  }
  return { ok: true, ...counts };
}

// The buyer's view of their plan, with the link that pays a refused payment. Null when the order was paid at once.
export async function buyerPlan(orderId) {
  const { data, error } = await table().select("seq, amount, late_fee, currency, due_at, status, attempts, next_attempt_at, pay_token").eq("order_id", orderId).order("seq");
  if (error) throw new Error(`Load payment plan: ${error.message}`);
  if (!data.length) return null;
  const payments = data.map((r) => ({
    number: r.seq + 1,
    amount: fromMinorUnits(Number(r.amount), r.currency),
    owed: fromMinorUnits(owed(r), r.currency),
    date: r.next_attempt_at || r.due_at,
    status: r.status,
    attempts: Number(r.attempts) || 0,
    payPath: ["scheduled", "failed"].includes(r.status) && r.attempts > 0 ? `/api/checkout/installment/${r.pay_token}` : "",
  }));
  return { currency: data[0].currency, payments, ...planProgress(payments) };
}

const BEING_CHARGED = { error: "We're taking this payment right now. Please check again in a few minutes.", status: 409 };
const SETTLE_MS = 10 * 60_000;

// Keeps the background job from charging the card while the buyer has the payment page open. False when it's already doing so.
async function holdOff(row, closesAt) {
  const until = closesAt + SETTLE_MS;
  if (row.status !== "scheduled" || Date.parse(row.next_attempt_at || row.due_at) > until) return true;
  const { data, error } = await table().update({ next_attempt_at: new Date(until).toISOString() }).eq("id", row.id).eq("status", "scheduled").select("id");
  if (error) throw new Error(`Save payment: ${error.message}`);
  return data.length > 0;
}

// The Stripe page for one unpaid payment, from the link in the buyer's email. It closes after half an hour.
export async function payInstallment(token, base) {
  const { data: row, error } = await table().select("*").eq("pay_token", token).maybeSingle();
  if (error) throw new Error(`Load payment: ${error.message}`);
  if (!row) return { error: "This payment link isn't valid.", status: 404 };
  if (row.status === "paid") return { error: "This payment has already been made. Thank you.", status: 200 };
  if (row.status === "charging") return BEING_CHARGED;
  if (row.status === "cancelled") return { error: "This order was cancelled, so there's nothing to pay.", status: 409 };
  const order = await orderOf(row);
  const route = await saleChannel(row.project_id, "this payment can't be made online yet");
  if (route.error) return route;
  const closesAt = Date.now() + HELD_SESSION_MS;
  if (!(await holdOff(row, closesAt))) return BEING_CHARGED;
  const eventUrl = `${base}/e/${row.event_id}`;
  const url = await openCheckout({
    channel: route.channel,
    projectId: row.project_id,
    reference: row.event_id,
    items: [
      { name: `Payment ${row.seq + 1}: ${order.event?.name || "Tickets"}`.slice(0, 250), amount: Number(row.amount), quantity: 1 },
      ...(Number(row.late_fee) > 0 ? [{ name: "Late fee", amount: Number(row.late_fee), quantity: 1 }] : []),
    ],
    currency: row.currency,
    successUrl: `${base}/api/checkout/installment/${token}?paid=1`,
    cancelUrl: eventUrl,
    email: order.buyer_email || undefined,
    metadata: { kind: "installment", installmentId: row.id, eventId: row.event_id },
    expiresAt: closesAt,
  });
  return { url };
}

// A payment made through that link, once Stripe confirms it. One that isn't needed any more is refunded.
export async function settleInstallment(session, { channel, confirm }) {
  const { data: row, error } = await table().select("*").eq("id", session.metadata.installmentId).maybeSingle();
  if (error) throw new Error(`Load payment: ${error.message}`);
  if (!row || !(await confirm(session, channel, { projectId: row.project_id }))) return null;
  const intent = idOf(session.payment_intent);
  if (await markPaid(row, intent)) return { paid: true };
  await sendBack(row, { intentId: intent, amount: session.amount_total ?? owed(row), channel });
  return { already: true };
}
