import { completeOrder } from "@/lib/checkout/complete";
import { loadStripePayment } from "@/lib/checkout/payments";

export { fileOrderRegistration, sendNewOrderTickets, sendTicketConfirmation } from "@/lib/checkout/complete";

// Books the tickets of a Stripe Checkout Session, from the webhook and from the page the buyer returns to.
export async function fulfillCheckoutSession(
  sessionId,
  { source = "return", stripeEventId = null, checkoutSession = null, defer = null, channel = { kind: "platform" }, closeUnpaid = false } = {},
) {
  const { problem, payment } = await loadStripePayment(sessionId, { channel, checkoutSession, stripeEventId, closeUnpaid });
  return problem || completeOrder(payment, { source, defer });
}
