import { stripeForChannel } from "@/lib/pay/server";

// Sends a whole payment back. Safe to repeat: Stripe answers the second full refund with charge_already_refunded.
export async function returnPayment(intent, channel, metadata) {
  const { stripe, options } = stripeForChannel(channel);
  try {
    const refund = await stripe.refunds.create({ payment_intent: intent, metadata }, options);
    if (refund.status === "failed" || refund.status === "canceled") throw new Error(`Stripe couldn't refund ${intent}.`);
  } catch (error) {
    if (error?.code !== "charge_already_refunded") throw error;
  }
}
