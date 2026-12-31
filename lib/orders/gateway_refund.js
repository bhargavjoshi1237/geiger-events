import { fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { pay } from "@/lib/pay/server";
import { ApiError } from "@/lib/staff_access/errors";

// Refunds an order that was paid through Square or PayPal. Same answer as the Stripe side in refund.js.

const refused = (message) => new ApiError("refund_refused", 409, message);

// Only a clear no says that nothing was sent.
function refundProblem(error, label) {
  if (error instanceof ApiError) return error;
  console.error(`[orders.refund.${label}]`, error?.code || "", error?.message || error);
  if (error?.code === "invalid_amount" || error?.code === "not_refundable") {
    return refused(`${label} shows less left to refund on this payment. If you refunded it there, record it here as Manual.`);
  }
  if (error?.code === "token_missing") return refused(`Geiger can't reach the ${label} account that took this payment. Reconnect it, or refund it in ${label} and record it here as Manual.`);
  if (error?.final) return refused(error.message);
  return new ApiError("provider_unavailable", 502, `${label} didn't confirm this refund. Try the same amount again in a minute; the buyer won't be refunded twice.`);
}

export async function sendThroughGateway({ provider, order, event, amount, recorded }) {
  const { label, payments } = pay.gateway(provider);
  const paymentId = order.stripe_session_id;
  try {
    const payment = await payments.get(paymentId).catch((error) => {
      if (error?.code === "not_found") return null;
      throw error;
    });
    // Members can edit order rows, so the payment itself must name this order's event.
    if (!payment || !event || event.project_id !== order.project_id || payment.project_id !== event.project_id || payment.metadata?.eventId !== order.event_id) {
      throw new ApiError("invalid_state", 409, `We couldn't match this order to a ${label} payment, so nothing was refunded. Refund it in ${label}, then record it here as Manual.`);
    }
    const minor = toMinorUnits(amount, payment.currency);
    const known = new Set(recorded);
    // A refund that was sent but never saved is picked up here instead of being sent twice.
    const earlier = (await payments.refunds(paymentId)).find((item) => item.tag === order.id && item.status !== "failed" && !known.has(item.id));
    const refund = earlier || (await payments.refund({ paymentId, amount: minor, tag: order.id, key: `${order.id}-${known.size}-${minor}` })).refund;
    return { id: refund.id, amount: fromMinorUnits(refund.amount, payment.currency), asked: refund.amount === minor };
  } catch (error) {
    throw refundProblem(error, label);
  }
}
