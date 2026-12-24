import { formatMoney, fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { SUITE_ORIGIN } from "@/lib/desktop/config";
import { sendSuiteEmail } from "@/lib/email/client";
import { afterRefusal, owed, planProgress } from "@/lib/orders/plan_rules";
import { openCheckout } from "@/lib/pay/open_checkout";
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

async function markPaid(row, intentId) {
  const { data, error } = await table()
    .update({ status: "paid", paid_at: new Date().toISOString(), payment_intent_id: intentId, last_error: "", next_attempt_at: null, claimed_at: null })
    .eq("id", row.id)
    .neq("status", "paid")
    .select("id");
  if (error) throw new Error(`Save payment: ${error.message}`);
  if (!data.length) return false;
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

async function chargeOne(row) {
  const order = await orderOf(row);
  if (order.cancelled_at || order.status === "refunded") {
    await table().update({ status: "cancelled", claimed_at: null }).eq("id", row.id);
    return "cancelled";
  }
  const { stripe, options } = stripeForChannel({ kind: row.channel, stripeAccount: row.stripe_account });
  let refusal = null;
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
    if (intent.status === "succeeded") {
      await markPaid(row, intent.id);
      return "paid";
    }
    // A bank that wants the buyer present gets the email link instead.
    refusal = "The bank wants the buyer to confirm this payment.";
    await stripe.paymentIntents.cancel(intent.id, {}, options).catch(() => {});
  } catch (error) {
    // Only the card or the request itself being refused counts; anything else is tried again as it was.
    if (error?.type !== "StripeCardError" && error?.type !== "StripeInvalidRequestError") throw error;
    refusal = error.message;
  }
  const lateFee = toMinorUnits(Number(order.metadata?.plan?.lateFee) || 0, row.currency);
  const next = afterRefusal(row, { lateFee, message: refusal });
  const { error } = await table().update(next).eq("id", row.id).eq("status", "charging");
  if (error) throw new Error(`Save refusal: ${error.message}`);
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

// The Stripe page for one unpaid payment, from the link in the buyer's email.
export async function payInstallment(token, base) {
  const { data: row, error } = await table().select("*").eq("pay_token", token).maybeSingle();
  if (error) throw new Error(`Load payment: ${error.message}`);
  if (!row) return { error: "This payment link isn't valid.", status: 404 };
  if (row.status === "paid") return { error: "This payment has already been made. Thank you.", status: 200 };
  if (row.status === "charging") return { error: "We're taking this payment right now. Please check again in a few minutes.", status: 409 };
  if (row.status === "cancelled") return { error: "This order was cancelled, so there's nothing to pay.", status: 409 };
  const order = await orderOf(row);
  const route = await saleChannel(row.project_id, "this payment can't be made online yet");
  if (route.error) return route;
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
  });
  return { url };
}

// A payment made through that link, once Stripe confirms it.
export async function settleInstallment(session, { channel, confirm }) {
  const { data: row, error } = await table().select("*").eq("id", session.metadata.installmentId).maybeSingle();
  if (error) throw new Error(`Load payment: ${error.message}`);
  if (!row || !(await confirm(session, channel, { projectId: row.project_id }))) return null;
  const intent = idOf(session.payment_intent);
  if (row.status === "paid") {
    if (row.payment_intent_id !== intent) console.error(`[plans.settle] installment ${row.id} was paid twice; refund ${intent}`);
    return { already: true };
  }
  await markPaid(row, intent);
  return { paid: true };
}
