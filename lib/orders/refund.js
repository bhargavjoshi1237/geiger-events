import { formatMoney, fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { freeOrderPlaces } from "@/lib/control/queries";
import { ORDER_COLUMNS, REFUND_METHODS, parseRefund } from "@/lib/control/records";
import { chargedShare } from "@/lib/events/currencies";
import { closeRefundedPlan } from "@/lib/orders/plan_close";
import { paidSoFar, spreadRefund } from "@/lib/orders/plan_rules";
import { paidSeatChanges } from "@/lib/orders/seat_change_payments";
import { isGateway } from "@/lib/pay/gateway_names";
import { confirmChannel, stripeForChannel } from "@/lib/pay/server";
import { ApiError } from "@/lib/staff_access/errors";
import { adminClient } from "@/lib/supabase/admin";
import { gatewayPayment } from "./gateway_refund";
import { refundProblem, unrecordedRefund } from "./refund_rules";

// Refunds an order: an online payment goes back through whoever took it first, then the refund is recorded. Callers authorise the user.

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const COLUMNS = `${ORDER_COLUMNS},metadata,stripe_session_id,stripe_payment_details`;

const unavailable = (message = "Couldn't reach the server. Nothing was refunded. Try again.") =>
  new ApiError("service_unavailable", 503, message);

async function load(query, label) {
  const { data, error } = await query;
  if (!error) return data;
  console.error(`[orders.refund.${label}]`, error.message);
  if (error.code === "42703") throw unavailable("Card refunds need the latest database update. Nothing was refunded.");
  throw unavailable();
}

// The orders one season ticket payment covers, or null. Members can edit order rows, so this reads the purchase itself.
async function seasonOrders(db, seasonOrderId, order) {
  if (!UUID.test(String(seasonOrderId || ""))) return null;
  const row = await load(db.from("season_orders").select("order_ids").eq("id", seasonOrderId).eq("project_id", order.project_id).eq("status", "Booked").maybeSingle(), "season");
  return row?.order_ids?.includes(order.id) ? row.order_ids : null;
}

// The row that holds the card payment. A group booking or a season ticket is one payment kept on its first order, so the others borrow it.
async function payingOrder(db, order) {
  const groupId = order.metadata?.group?.id;
  if (!order.stripe_session_id && order.metadata?.season?.id) {
    const together = await seasonOrders(db, order.metadata.season.id, order);
    const rows = together ? await load(db.from("event_orders").select("stripe_session_id,stripe_payment_details").in("id", together).not("stripe_session_id", "is", null).limit(1), "season") : [];
    return rows[0] ? { ...order, ...rows[0] } : order;
  }
  if (order.stripe_session_id || !groupId) return order;
  const rows = await load(
    db.from("event_orders").select("stripe_session_id,stripe_payment_details").eq("event_id", order.event_id).eq("metadata->group->>id", groupId).not("stripe_session_id", "is", null).limit(1),
    "group",
  );
  return rows[0] ? { ...order, ...rows[0] } : order;
}

// Sends a part of a Stripe payment back. Resolves to the refund, its amount in the smallest unit.
const stripeSender = ({ stripe, options }, order) => async (part, recorded) => {
  try {
    // A refund Stripe already sent but we failed to record is picked up here instead of being sent twice.
    const sent = await stripe.refunds.list({ payment_intent: part.intent, limit: 100 }, options);
    let refund = unrecordedRefund(sent.data, order.id, recorded);
    // ponytail: the key only guards double clicks, so it changes every minute; Stripe would replay an old refusal for a day otherwise.
    refund ??= await stripe.refunds.create(
      { payment_intent: part.intent, amount: part.amount, metadata: { orderId: order.id, eventId: order.event_id } },
      { ...options, idempotencyKey: `order-refund-${order.id}-${recorded.length}-${part.amount}-${Math.floor(Date.now() / 60000)}` },
    );
    if (refund.status === "failed" || refund.status === "canceled") throw new ApiError("refund_failed", 502, "Stripe couldn't send this refund. Nothing was refunded.");
    return refund;
  } catch (error) {
    throw refundProblem(error);
  }
};

// The payment behind an order: { intent, currency, send(part, recorded) }. Members can edit order rows, so the payment itself must name this order's event.
async function orderPayment(db, order) {
  const event = await load(db.from("events").select("id,project_id").eq("id", order.event_id).maybeSingle(), "event");
  const provider = order.stripe_payment_details?.channel;
  return isGateway(provider) ? gatewayPayment({ provider, order, event }) : stripePayment(db, order, event);
}

async function stripePayment(db, order, event) {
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
    (session.metadata?.kind === "season" ? Boolean(await seasonOrders(db, session.metadata.seasonOrderId, order)) : session.metadata?.eventId === order.event_id) &&
    (channel.kind !== "connected" || (await confirmChannel(session, channel, { projectId: event.project_id })));
  const intent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!ours || !intent || session.payment_status !== "paid") {
    throw new ApiError("invalid_state", 409, "We couldn't match this order to a card payment, so nothing was refunded. Refund it from your Stripe dashboard, then record it here as Manual.");
  }
  return { intent, currency: session.currency, send: stripeSender({ stripe, options }, order) };
}

// What to send back and from which payment, in the currency the card was charged in.
async function refundParts(db, order, amount, payment, changes) {
  const { intent, currency } = payment || changes[0];
  if (changes.length) {
    // Seats the buyer changed later were paid for separately, so the first payment is what's left of the order's total.
    const sum = (key) => changes.reduce((total, c) => total + c[key], 0);
    const first = payment && { intent, paid: toMinorUnits(order.total, currency) - sum("paid"), refunded: Math.max(0, toMinorUnits(order.refunded_total || 0, currency) - sum("refunded")) };
    const payments = [...(first ? [first] : []), ...changes];
    const parts = spreadRefund(payments, toMinorUnits(amount, currency));
    if (!parts) {
      throw new ApiError("invalid_state", 409, `Only ${formatMoney(paidSoFar(payments), currency, "en-US")} was paid by card and not refunded, so that's the most you can send back that way.`);
    }
    return parts;
  }
  if (order.metadata?.plan) {
    const rows = await load(db.from("order_installments").select("id,seq,amount,late_fee,refunded,payment_intent_id").eq("order_id", order.id).eq("status", "paid").order("seq"), "plan");
    // A late fee isn't part of the order's total, so it isn't refunded with it.
    const payments = rows.map((r) => ({ id: r.id, intent: r.payment_intent_id, paid: Number(r.amount), refunded: Number(r.refunded) }));
    const parts = spreadRefund(payments, toMinorUnits(amount, currency));
    if (!parts) {
      throw new ApiError("invalid_state", 409, `Only ${formatMoney(paidSoFar(payments), currency, "en-US")} has been paid on this payment plan and not refunded, so that's the most you can send back. Cancel the order to stop the other payments.`);
    }
    return parts;
  }
  const charge = order.metadata?.charge;
  if (charge?.currency === currency && Number(charge.rate) > 0) {
    // Order amounts are in the event's currency; whole cents of it are enough to share out the charge.
    const cents = (n) => Math.round(Number(n || 0) * 100);
    const share = chargedShare({ charge: toMinorUnits(charge.amount, currency), total: cents(order.total), refundedBefore: cents(order.refunded_total), amount: cents(amount) });
    return [{ intent, amount: share }];
  }
  return [{ intent, amount: toMinorUnits(amount, currency) }];
}

// Sends one part. Returns the refund and its amount in the order's own currency.
async function sendPart(order, part, payment, recorded) {
  // A change of seats was its own payment, always at Stripe.
  const send = part.channel ? stripeSender(stripeForChannel(part.channel), order) : payment.send;
  const currency = part.currency || payment.currency;
  const rate = order.metadata?.charge?.currency === currency ? Number(order.metadata.charge.rate) || 1 : 1;
  const refund = await send(part, recorded);
  return { id: refund.id, minor: refund.amount, amount: Math.round((fromMinorUnits(refund.amount, currency) / rate) * 100) / 100, asked: refund.amount === part.amount };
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

// Whether the tickets go back on sale is decided before the refund is saved, as a fully refunded order gives its places back at once.
async function keepPlaces(db, order, amount, keep) {
  const cents = (n) => Math.round((Number(n) || 0) * 100);
  if (cents(order.refunded_total) + cents(amount) < cents(order.total)) return;
  await load(db.from("event_orders").update({ keep_places: keep }).eq("id", order.id), "places");
}

async function endPlan(db, order, refundedTotal, actor) {
  try {
    return await closeRefundedPlan(db, order, { refundedTotal, actor });
  } catch (error) {
    console.error("[orders.refund.plan]", order.id, error);
    throw new ApiError("not_closed", 502, "The buyer has been refunded, but their payment plan couldn't be stopped. Cancel the order so no more payments are taken.");
  }
}

// body: { amount, reasonCode?, reason?, method?, restock? }. "auto" means the card when the order was paid online, otherwise record only.
export async function refundOrder({ orderId, body, actor = "" }) {
  const db = adminClient();
  if (!db) throw unavailable();
  const order = await load(db.from("event_orders").select(COLUMNS).eq("id", orderId).maybeSingle(), "order");
  if (!order) throw new ApiError("not_found", 404, "Order not found.");
  if (order.cancelled_at) throw new ApiError("invalid_state", 409, "This order is cancelled.");

  const { amount, reason, reasonCode } = parseRefund(body, order);
  const paying = await payingOrder(db, order);
  const changes = await paidSeatChanges(db, order.id).catch((error) => {
    console.error("[orders.refund.changes]", error);
    throw unavailable();
  });
  const paidOnline = Boolean(paying.stripe_session_id) || changes.length > 0;
  const method = body?.method === "auto" ? (paidOnline ? "original" : "manual") : REFUND_METHODS.includes(body?.method) ? body.method : "manual";
  if (method === "original" && !paidOnline) {
    throw new ApiError("invalid_state", 409, "This order wasn't paid online, so there's no card to refund. Record it as Manual instead.");
  }

  await keepPlaces(db, order, amount, body?.restock === false);
  const details = { reason, reasonCode, method, actor };
  const rows = method === "original" ? await refundToCard(db, paying, amount, details, changes) : [{ row: await record(db, order, { amount, ...details }), asked: true }];
  const { row } = rows.at(-1);
  const refundedTotal = Number(row.refunded_total);
  const orderTotal = Number(row.order_total);
  // Only a full refund puts the tickets, seats and booths back on sale, unless the organiser would rather keep them.
  if (orderTotal > 0 && refundedTotal >= orderTotal) {
    if (body?.restock !== false) await freeOrderPlaces(db, order.id, actor);
  } else if (await endPlan(db, order, refundedTotal, actor)) {
    await freeOrderPlaces(db, order.id, actor);
  }
  const earlier = rows.find((r) => !r.asked);
  if (earlier) {
    throw new ApiError("earlier_refund", 409, `An earlier refund of ${earlier.amount.toFixed(2)} had reached the buyer but wasn't saved. It's saved now and nothing new was sent. Check what's left, then try again.`);
  }
  return { refunded: amount, refundedTotal, orderTotal, stripe: method === "original" };
}

// Every part is recorded as soon as it has been sent, so a failure half way leaves the order right.
async function refundToCard(db, order, amount, details, changes) {
  // Without this column the refund couldn't be recorded afterwards, so stop before any money moves.
  const known = await load(db.from("order_refunds").select("stripe_refund_id").eq("order_id", order.id).not("stripe_refund_id", "is", null), "recorded");
  const recorded = known.map((r) => r.stripe_refund_id);
  const payment = order.stripe_session_id ? await orderPayment(db, order) : null;
  const parts = await refundParts(db, order, amount, payment, changes);
  const rows = [];
  for (const part of parts) {
    const sent = await sendPart(order, part, payment, recorded);
    // A single part that went out as asked is recorded as the amount staff typed, so conversion never shifts it by a cent.
    const value = parts.length === 1 && sent.asked ? amount : sent.amount;
    rows.push({ row: await record(db, order, { amount: value, ...details, stripeRefundId: sent.id }), asked: sent.asked, amount: sent.amount });
    recorded.push(sent.id);
    if (part.id) {
      const { error } = await db.from(part.channel ? "seat_changes" : "order_installments").update({ refunded: part.refunded + sent.minor }).eq("id", part.id);
      if (error) console.error("[orders.refund.part]", part.id, error.message);
    }
    if (!sent.asked) break;
  }
  return rows;
}
