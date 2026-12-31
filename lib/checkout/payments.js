import { fromMinorUnits } from "@geiger/pay";

import { channelFromParam, confirmChannel, pay, stripeForChannel } from "@/lib/pay/server";
import { adminClient } from "@/lib/supabase/admin";
import { getEvent } from "@/lib/supabase/events";

// Reads a payment from whoever took it, in one shape booking understands. Both loaders resolve to { problem } for the buyer, or:
//   key        the id kept on the order, so one payment makes one order
//   meta       the order, as the checkout route wrote it
//   buyer      { name, email } from the payment form
//   intent     the provider's own payment id, which a buyer can quote
//   settle     set while the money is only on hold: settle({ book, unbook }) books, then charges it
//   hold()     how that hold stands: { status, failed, heldUntil }
//   release(reason)  lets the hold go; false when it had already been charged
//   receipt({ source })  { total, returnUrl, details }, read after booking; `details` are kept on the order

const STRIPE_EXPANSIONS = [
  "payment_intent.payment_method",
  "payment_intent.latest_charge.balance_transaction",
];

function safeStripeValue(value) {
  if (Array.isArray(value)) return value.map(safeStripeValue);
  if (!value || typeof value !== "object") return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "client_secret")
      .map(([key, child]) => [key, safeStripeValue(child)]),
  );
}

async function retrieveCheckoutDetails(sessionId, channel) {
  const { stripe, options } = stripeForChannel(channel);
  const session = await stripe.checkout.sessions.retrieve(
    sessionId,
    { expand: STRIPE_EXPANSIONS },
    options,
  );

  const lineItems = [];
  for await (const item of stripe.checkout.sessions.listLineItems(
    sessionId,
    { limit: 100 },
    options,
  )) {
    lineItems.push(item);
  }
  session.line_items = {
    object: "list",
    data: lineItems,
    has_more: false,
    url: `/v1/checkout/sessions/${sessionId}/line_items`,
  };

  return session;
}

function paymentIntentId(session) {
  return typeof session.payment_intent === "string"
    ? session.payment_intent
    : session.payment_intent?.id || null;
}

// getEvent answers null for a failed read too, and a payment must not be turned away over that: throwing gets it tried again.
async function eventForPayment(eventId) {
  const event = await getEvent(eventId, { client: adminClient() });
  if (event || !eventId) return event;
  const { data, error } = await adminClient().from("events").select("id").eq("id", eventId).is("deleted_at", null).maybeSingle();
  if (error || data) throw new Error(`Load event ${eventId}: ${error?.message || "read failed"}`);
  return null;
}

// Closes a payment nobody has made yet, so it can't go through after its buyer is told they weren't charged. Resolves to the
// session as it is afterwards: if it was paid in that same moment, closing fails and the paid session comes back.
async function closeUnpaidSession(session, { stripe, options }) {
  try {
    await stripe.checkout.sessions.expire(session.id, {}, options);
    return { ...session, status: "expired" };
  } catch (error) {
    const now = await stripe.checkout.sessions.retrieve(session.id, {}, options);
    if (now.status === "open") throw error;
    return now;
  }
}

const NOT_PAID = {
  ok: false,
  status: "unpaid",
  paid: false,
  error: "This payment wasn't completed, so you haven't been charged.",
};
const PROCESSING = {
  ok: false,
  status: "unpaid",
  paid: true,
  error: "Your bank is still processing this payment. Your tickets are booked once it clears, so please don't pay again.",
};

// `closeUnpaid` closes a payment nobody has made, for a buyer who is about to be told they weren't charged.
export async function loadStripePayment(sessionId, { channel, checkoutSession = null, stripeEventId = null, closeUnpaid = false }) {
  const { stripe, options } = stripeForChannel(channel);
  let session = checkoutSession || (await stripe.checkout.sessions.retrieve(sessionId, {}, options));
  if (closeUnpaid && session.status === "open" && session.metadata?.eventId) {
    session = await closeUnpaidSession(session, { stripe, options });
  }
  // An event with card checks: the card is on hold, and is only charged once it passes and the tickets are booked.
  const held = session.payment_status !== "paid" && pay.holds.isHeld(session);
  if (session.payment_status !== "paid" && !held) {
    return { problem: { ...(session.status === "complete" ? PROCESSING : NOT_PAID), status: session.payment_status } };
  }

  const meta = session.metadata || {};
  if (!(await confirmChannel(session, channel, await eventForPayment(meta.eventId)))) {
    console.warn(`[checkout.fulfill] session ${session.id} refused on the ${channel.kind} channel`);
    const demo = channel.kind === "demo" || meta.paymentMode === "demo";
    return {
      problem: {
        ok: false,
        error: demo
          ? "This event has stopped taking demo payments, so no tickets were issued."
          : "We couldn't match this payment to the event.",
      },
    };
  }

  const buyer = session.customer_details || {};
  const target = { stripe, options, session };
  return {
    payment: {
      key: session.id,
      meta,
      buyer: { name: buyer.individual_name || buyer.name || "", email: buyer.email || "" },
      intent: paymentIntentId(session),
      settle: held ? (work) => pay.holds.settle({ ...target, ...work }) : null,
      hold: () => pay.holds.read(target),
      release: (reason) => pay.holds.release({ ...target, reason }),
      async receipt({ source }) {
        let detailed = session;
        let details = null;
        try {
          detailed = await retrieveCheckoutDetails(session.id, channel);
          details = {
            schemaVersion: 1,
            capturedAt: new Date().toISOString(),
            source,
            stripeEventId,
            // demo = Geiger's sandbox, connected = the organization's Stripe account, platform = before Connect.
            channel: meta.paymentMode === "demo" ? "demo" : channel.kind,
            stripeAccount: channel.stripeAccount || null,
            checkoutSession: safeStripeValue(detailed),
          };
        } catch (error) {
          console.error("[checkout.fulfill] Stripe enrichment failed", error);
        }
        return {
          total: typeof detailed.amount_total === "number" ? fromMinorUnits(detailed.amount_total, detailed.currency || "usd") : null,
          returnUrl: detailed.return_url || detailed.success_url || "",
          details,
        };
      },
    },
  };
}

// A Square or PayPal payment. The order is kept in our own ledger, so nothing the provider sends back can change it.
export async function loadGatewayPayment(provider, paymentId, { closeUnpaid = false } = {}) {
  const { payments } = pay.gateway(provider);
  const record = await payments.get(paymentId);
  const event = await eventForPayment(record.metadata?.eventId);
  if (!event?.projectId || record.project_id !== event.projectId) {
    return { problem: { ok: false, error: "We couldn't match this payment to the event." } };
  }

  let now = await payments.read(paymentId);
  // Paid in the same moment it was being closed: carry on with the payment.
  if (now.status === "open" && closeUnpaid && !(await payments.close(paymentId))) now = await payments.read(paymentId);
  if (now.status === "waiting") return { problem: PROCESSING };
  if (now.status !== "held" && now.status !== "charged") return { problem: NOT_PAID };

  return {
    payment: {
      key: record.id,
      meta: record.metadata || {},
      buyer: { name: now.buyer?.name || "", email: now.buyer?.email || "" },
      intent: now.externalId,
      settle: now.status === "held" ? (work) => payments.settle({ paymentId, ...work }) : null,
      hold: () => payments.read(paymentId),
      release: (reason) => payments.release({ paymentId, reason }),
      receipt: async ({ source }) => ({
        total: fromMinorUnits(record.amount, record.currency),
        returnUrl: record.details?.returnUrl || "",
        details: {
          schemaVersion: 1,
          capturedAt: new Date().toISOString(),
          source,
          channel: provider,
          provider,
          paymentId: record.id,
          providerPaymentId: now.externalId,
          amount: record.amount,
          currency: record.currency,
          method: now.method || null,
          card: now.card || null,
        },
      }),
    },
  };
}

const GATEWAYS = new Set(["square", "paypal"]);
export const isGateway = (name) => GATEWAYS.has(name);

// `name` is the `pay` part of a payment's return address: a provider, "demo", or the Stripe account that took it.
export function loadPayment(name, id, options = {}) {
  return isGateway(name) ? loadGatewayPayment(name, id, options) : loadStripePayment(id, { ...options, channel: channelFromParam(name) });
}
