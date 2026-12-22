import { ApiError } from "../staff_access/errors.js";

// A refund we sent for this order that Stripe has and our records don't, or null.
export function unrecordedRefund(refunds, orderId, recordedIds) {
  const recorded = new Set(recordedIds);
  return (
    (refunds || []).find(
      (r) => r.metadata?.orderId === orderId && !recorded.has(r.id) && r.status !== "failed" && r.status !== "canceled",
    ) || null
  );
}

const REFUSED = {
  charge_already_refunded: "Stripe shows this payment as already refunded. If you refunded it there, record it here as Manual.",
  charge_disputed: "The buyer has disputed this payment with their bank, so it can't be refunded here. Answer the dispute in your Stripe dashboard.",
  balance_insufficient: "Your Stripe balance is too low for this refund. Add funds in Stripe, then try again.",
  insufficient_funds: "Your Stripe balance is too low for this refund. Add funds in Stripe, then try again.",
  resource_missing: "Stripe couldn't find this payment, so nothing was refunded. Check it in your Stripe dashboard.",
};

// A Stripe failure as a message staff can act on; an unclear one never claims that nothing was sent.
export function refundProblem(error) {
  if (error instanceof ApiError) return error;
  console.error("[orders.refund.stripe]", error?.code || error?.type || "", error?.message || error);
  if (REFUSED[error?.code]) return new ApiError("refund_refused", 409, REFUSED[error.code]);
  if (error?.type === "StripePermissionError" || error?.type === "StripeAuthenticationError") {
    return new ApiError("refund_refused", 409, "Geiger can't reach the Stripe account that took this payment. Refund it from your Stripe dashboard, then record it here as Manual.");
  }
  if (error?.type === "StripeInvalidRequestError") {
    return new ApiError("refund_refused", 409, "Stripe refused this refund, so nothing was sent. Check the payment in your Stripe dashboard.");
  }
  return new ApiError("stripe_unavailable", 502, "Stripe didn't confirm this refund. Try the same amount again in a minute; the buyer won't be refunded twice.");
}
