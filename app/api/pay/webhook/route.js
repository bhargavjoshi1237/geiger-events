import { after } from "next/server";

import { recordOutsideRefunds, syncDispute } from "@/lib/orders/stripe_events";
import { fulfilOther } from "@/lib/pay/fulfil_other";
import { tellPaymentFailed } from "@/lib/pay/payment_failed";
import { pay } from "@/lib/pay/server";
import { syncSubscription } from "@/lib/portal/memberships";
import { fulfillCheckoutSession } from "@/lib/stripe/fulfill-checkout";

const SUBSCRIPTION_EVENTS = new Set(["invoice.paid", "invoice.payment_failed", "customer.subscription.updated", "customer.subscription.deleted"]);

// Connect endpoint ("events on connected accounts"): everything sold on an organization's own Stripe account.
export const POST = pay.webhooks.handler({
  onPaymentSucceeded: async (payment, { event, session, stripeAccount }) => {
    if (!stripeAccount) return;
    const channel = { kind: "connected", stripeAccount };
    if (await fulfilOther(session, channel)) return;
    await fulfillCheckoutSession(session.id, {
      source: "webhook",
      stripeEventId: event.id,
      checkoutSession: session,
      defer: after,
      channel,
    });
  },
  onPaymentFailed: async (payment, { session }) => {
    after(() => tellPaymentFailed(session));
  },
  onEvent: async (event) => {
    if (!event.account) return;
    if (event.type?.startsWith("charge.dispute.")) await syncDispute(event, event.account);
    else if (event.type === "charge.refunded") await recordOutsideRefunds(event, event.account);
    else if (SUBSCRIPTION_EVENTS.has(event.type)) await syncSubscription(event, event.account);
  },
});
