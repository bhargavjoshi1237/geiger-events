import { completeOrder } from "@/lib/checkout/complete";
import { loadPayment } from "@/lib/checkout/payments";
import { settleWaitlistPayment } from "@/lib/waitlist/serve";

// Finishes a payment, from the provider's webhook and from the page the buyer returns to. `name` says who took it (the `pay`
// part of the return address); `options.closeUnpaid`, `checkoutSession` and `stripeEventId` are for reading it.
export async function fulfillPayment(name, id, { source = "return", defer = null, ...options } = {}) {
  const { problem, payment } = await loadPayment(name, id, options);
  if (problem) return problem;
  return payment.meta.waitlistEntry ? settleWaitlistPayment(payment, { name, source, defer }) : completeOrder(payment, { source, defer });
}
