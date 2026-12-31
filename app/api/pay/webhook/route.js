import { after } from "next/server";

import { pay } from "@/lib/pay/server";
import { fulfillCheckoutSession } from "@/lib/stripe/fulfill-checkout";

async function fulfill(payment, { event, session, stripeAccount }) {
  if (!stripeAccount) return;
  await fulfillCheckoutSession(session.id, {
    source: "webhook",
    stripeEventId: event.id,
    checkoutSession: session,
    defer: after,
    channel: { kind: "connected", stripeAccount },
  });
}

// Connect endpoint ("events on connected accounts"): ticket sales made on an organization's own Stripe account.
// A held card is checked, booked and charged here too, for buyers who close the page right after paying.
export const POST = pay.webhooks.handler({ onPaymentSucceeded: fulfill, onPaymentHeld: fulfill });
