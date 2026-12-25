import { after, NextResponse } from "next/server";

import { fulfilOther } from "@/lib/pay/fulfil_other";
import { tellPaymentFailed } from "@/lib/pay/payment_failed";
import { fulfillCheckoutSession } from "@/lib/stripe/fulfill-checkout";
import {
  demoWebhookSecret,
  getDemoStripe,
  getStripe,
  stripeWebhookSecret,
} from "@/lib/stripe/server";

const FULFILLMENT_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
]);

// Geiger's own Stripe account, plus the demo sandbox when it's a separate account with its own endpoint secret.
function endpoints() {
  return [
    { secret: stripeWebhookSecret(), stripe: getStripe(), channel: { kind: "platform" } },
    { secret: demoWebhookSecret(), stripe: getDemoStripe(), channel: { kind: "demo" } },
  ].filter((endpoint) => endpoint.secret && endpoint.stripe);
}

export async function POST(request) {
  const candidates = endpoints();
  if (!candidates.length) {
    return NextResponse.json({ error: "Stripe webhook is not configured." }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing Stripe signature." }, { status: 400 });
  }

  const body = await request.text();
  let event;
  let channel;
  for (const endpoint of candidates) {
    try {
      event = endpoint.stripe.webhooks.constructEvent(body, signature, endpoint.secret);
      channel = endpoint.channel;
      break;
    } catch (error) {
      if (endpoint === candidates.at(-1)) {
        console.error("[stripe.webhook] signature verification failed", error.message);
      }
    }
  }
  if (!event) {
    return NextResponse.json({ error: "Invalid Stripe signature." }, { status: 400 });
  }

  if (event.type === "checkout.session.async_payment_failed") {
    const session = event.data.object;
    after(() => tellPaymentFailed(session));
  }

  // Memberships and other extras are sold on the organiser's own account; here they are demo sales, or ones begun before accounts were connected.
  if (FULFILLMENT_EVENTS.has(event.type) && event.data.object.metadata?.kind) {
    const session = event.data.object;
    try {
      await fulfilOther(session, session.metadata.paymentMode === "demo" ? { kind: "demo" } : channel);
    } catch (error) {
      console.error("[stripe.webhook]", error);
      return NextResponse.json({ error: "Fulfillment failed." }, { status: 500 });
    }
    return NextResponse.json({ received: true });
  }

  // Sessions without an event belong to another Geiger product on the same Stripe account.
  if (FULFILLMENT_EVENTS.has(event.type) && event.data.object.metadata?.eventId) {
    try {
      await fulfillCheckoutSession(event.data.object.id, {
        source: "webhook",
        stripeEventId: event.id,
        checkoutSession: event.data.object,
        defer: after,
        channel,
      });
    } catch (error) {
      console.error("[stripe.webhook] fulfillment failed", error);
      return NextResponse.json({ error: "Fulfillment failed." }, { status: 500 });
    }
  }

  return NextResponse.json({ received: true });
}
