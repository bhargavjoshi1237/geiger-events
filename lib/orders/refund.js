import { fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { freeOrderPlaces } from "@/lib/control/queries";
import { ORDER_COLUMNS, REFUND_METHODS, parseRefund } from "@/lib/control/records";
import { isGateway } from "@/lib/pay/gateway_names";
import { confirmChannel, stripeForChannel } from "@/lib/pay/server";
import { ApiError } from "@/lib/staff_access/errors";
import { adminClient } from "@/lib/supabase/admin";
import { sendThroughGateway } from "./gateway_refund";
import { refundProblem, unrecordedRefund } from "./refund_rules";

// Refunds an order: an online payment goes back through whoever took it first, then the refund is recorded. Callers authorise the user.

const COLUMNS = `${ORDER_COLUMNS},stripe_session_id,stripe_payment_details`;

const unavailable = (message = "Couldn't reach the server. Nothing was refunded. Try again.") =>
  new ApiError("service_unavailable", 503, message);

async function load(query, label) {
  const { data, error } = await query;
  if (!error) return data;
  console.error(`[orders.refund.${label}]`, error.message);
  if (error.code === "42703") throw unavailable("Card refunds need the latest database update. Nothing was refunded.");
  throw unavailable();
}

// The Stripe payment behind an order. Members can edit order rows, so the payment itself must name this order's event.
async function orderPayment(event, order) {
  const details = order.stripe_payment_details || {};
  const channel =
    details.channel === "connected" ? { kind: "connected", stripeAccount: details.stripeAccount } : { kind: details.channel === "demo" ? "demo" : "platform" };
  const { stripe, options } = stripeForChannel(channel);
  if (!stripe) throw unavailable("Stripe isn't set up here, so nothing was refunded.");

  let session;
  try {
    session = await stripe.checkout.sessions.retrieve(order.stripe_session_id, {}, options);
  } catch (error) {
    throw refundProblem(error);
  }
  const ours =
    Boolean(event) &&
    event.project_id === order.project_id &&
    session.metadata?.eventId === order.event_id &&
    (channel.kind !== "connected" || (await confirmChannel(session, channel, { projectId: event.project_id })));
  const intent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!ours || !intent || session.payment_status !== "paid") {
    throw new ApiError("invalid_state", 409, "We couldn't match this order to a card payment, so nothing was refunded. Refund it from your Stripe dashboard, then record it here as Manual.");
  }
  return { stripe, options, intent, currency: session.currency };
}

async function sendThroughStripe({ order, event, amount, recorded }) {
  const { stripe, options, intent, currency } = await orderPayment(event, order);
  const minor = toMinorUnits(amount, currency);
  try {
    // A refund Stripe already sent but we failed to record is picked up here instead of being sent twice.
    const sent = await stripe.refunds.list({ payment_intent: intent, limit: 100 }, options);
    let refund = unrecordedRefund(sent.data, order.id, recorded);
    // ponytail: the key only guards double clicks, so it changes every minute; Stripe would replay an old refusal for a day otherwise.
    refund ??= await stripe.refunds.create(
      { payment_intent: intent, amount: minor, metadata: { orderId: order.id, eventId: order.event_id } },
      { ...options, idempotencyKey: `order-refund-${order.id}-${recorded.length}-${minor}-${Math.floor(Date.now() / 60000)}` },
    );
    if (refund.status === "failed" || refund.status === "canceled") throw new ApiError("refund_failed", 502, "Stripe couldn't send this refund. Nothing was refunded.");
    return { id: refund.id, amount: fromMinorUnits(refund.amount, currency), asked: refund.amount === minor };
  } catch (error) {
    throw refundProblem(error);
  }
}

async function sendBack(db, order, amount) {
  // Without this column the refund couldn't be recorded afterwards, so stop before any money moves.
  const rows = await load(db.from("order_refunds").select("stripe_refund_id").eq("order_id", order.id).not("stripe_refund_id", "is", null), "recorded");
  const event = await load(db.from("events").select("id,project_id").eq("id", order.event_id).maybeSingle(), "event");
  const provider = order.stripe_payment_details?.channel;
  const work = { order, event, amount, recorded: rows.map((row) => row.stripe_refund_id) };
  return isGateway(provider) ? sendThroughGateway({ ...work, provider }) : sendThroughStripe(work);
}

async function record(db, order, { amount, reason, reasonCode, method, actor, stripeRefundId }) {
  const args = {
    p_order_id: order.id,
    p_amount: amount,
    p_reason: reason,
    p_reason_code: reasonCode,
    p_method: method,
    p_actor: actor,
    ...(stripeRefundId ? { p_stripe_refund_id: stripeRefundId } : {}),
  };
  for (let attempt = stripeRefundId ? 3 : 1; attempt > 0; attempt--) {
    const { data, error } = await db.rpc("issue_order_refund", args);
    const row = Array.isArray(data) ? data[0] : data;
    if (!error && row?.ok) return row;
    console.error("[orders.refund.record]", order.id, stripeRefundId || "", error?.message || "not recorded");
  }
  if (!stripeRefundId) throw new ApiError("invalid_state", 409, "That refund couldn't be recorded. Check the amount left on the order.");
  throw new ApiError("not_recorded", 502, "The buyer has been refunded, but the order couldn't be updated. Refund the same amount again to finish; the buyer won't be refunded twice.");
}

// body: { amount, reasonCode?, reason?, method?, restock? }. "auto" means the card when the order was paid online, otherwise record only.
export async function refundOrder({ orderId, body, actor = "" }) {
  const db = adminClient();
  if (!db) throw unavailable();
  const order = await load(db.from("event_orders").select(COLUMNS).eq("id", orderId).maybeSingle(), "order");
  if (!order) throw new ApiError("not_found", 404, "Order not found.");
  if (order.cancelled_at) throw new ApiError("invalid_state", 409, "This order is cancelled.");

  const { amount, reason, reasonCode } = parseRefund(body, order);
  const paidOnline = Boolean(order.stripe_session_id);
  const method = body?.method === "auto" ? (paidOnline ? "original" : "manual") : REFUND_METHODS.includes(body?.method) ? body.method : "manual";
  if (method === "original" && !paidOnline) {
    throw new ApiError("invalid_state", 409, "This order wasn't paid online, so there's no card to refund. Record it as Manual instead.");
  }

  const sent = method === "original" ? await sendBack(db, order, amount) : null;
  const row = await record(db, order, { amount: sent?.amount ?? amount, reason, reasonCode, method, actor, stripeRefundId: sent?.id });
  const refundedTotal = Number(row.refunded_total);
  const orderTotal = Number(row.order_total);
  // Only a full refund puts the tickets back on sale, unless the organiser would rather keep them.
  if (orderTotal > 0 && refundedTotal >= orderTotal && body?.restock !== false) await freeOrderPlaces(db, order.id, actor);
  if (sent && !sent.asked) {
    throw new ApiError("earlier_refund", 409, `An earlier refund of ${sent.amount.toFixed(2)} had reached the buyer but wasn't saved. It's saved now and nothing new was sent. Check what's left, then try again.`);
  }
  return { refunded: amount, refundedTotal, orderTotal, stripe: Boolean(sent) };
}
