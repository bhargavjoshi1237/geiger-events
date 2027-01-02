import { fromMinorUnits } from "@geiger/pay";

import { isGateway } from "@/lib/pay/gateway_names";
import { returnPayment } from "@/lib/pay/return_payment";
import { channelFromParam, confirmChannel, pay, stripeForChannel } from "@/lib/pay/server";
import { adminClient } from "@/lib/supabase/admin";
import { getEvent } from "@/lib/supabase/events";

// Reads a payment from whoever took it, in one shape booking understands. Both loaders resolve to { problem } for the buyer, or:
//   key        the id kept on the order, so one payment makes one order
//   meta       the order, as the checkout route wrote it
//   event      the event it was for
//   buyer      { name, email } from the payment form
//   amount, currency  what was charged or is on hold, in the currency's smallest unit
//   intent     the provider's own payment id, which a buyer can quote
//   settle     set while the money is only on hold: settle({ book, unbook }) books, then charges it. Also set once the money
//              was let go, when it cancels a booking that was left behind
//   ended      the provider let the money go, or never took it
//   hold()     how that hold stands: { status, failed, heldUntil }
//   release(reason)  lets the hold go; false when it had already been charged
//   giveBack(reason)  returns all of the money: "released" when it was only on hold, else "refunded". Safe to repeat
//   returned()  true once a charge has been given back in full
//   stripe     { session, channel } at Stripe, where a payment plan charges the same card again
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

// What an order keeps about its Stripe payment; refunds read the account from it.
// demo = Geiger's sandbox, connected = the organization's Stripe account, platform = before Connect.
export const stripeDetails = (session, { source, stripeEventId = null, channel }) => ({
  schemaVersion: 1,
  capturedAt: new Date().toISOString(),
  source,
  stripeEventId,
  channel: session.metadata?.paymentMode === "demo" ? "demo" : channel.kind,
  stripeAccount: channel.stripeAccount || null,
  checkoutSession: safeStripeValue(session),
});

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

const NOT_MATCHED = { ok: false, error: "We couldn't match this payment to the event." };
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
  // A membership, plan payment or transfer fee is not a ticket sale, however it reached this function.
  if (session.metadata?.kind) return { problem: NOT_MATCHED };
  if (closeUnpaid && session.status === "open" && session.metadata?.eventId) {
    session = await closeUnpaidSession(session, { stripe, options });
  }
  // An event with card checks: the card is on hold, and is only charged once it passes and the tickets are booked.
  const held = session.payment_status !== "paid" && pay.holds.isHeld(session);
  if (session.payment_status !== "paid" && !held) {
    return { problem: { ...(session.status === "complete" ? PROCESSING : NOT_PAID), status: session.payment_status } };
  }

  const meta = session.metadata || {};
  const event = await eventForPayment(meta.eventId);
  if (!(await confirmChannel(session, channel, event))) {
    console.warn(`[checkout.fulfill] session ${session.id} refused on the ${channel.kind} channel`);
    const demo = channel.kind === "demo" || meta.paymentMode === "demo";
    return {
      problem: demo ? { ok: false, error: "This event has stopped taking demo payments, so no tickets were issued." } : NOT_MATCHED,
    };
  }

  const buyer = session.customer_details || {};
  const target = { stripe, options, session };
  const intent = paymentIntentId(session);
  return {
    payment: {
      key: session.id,
      meta,
      event,
      buyer: { name: buyer.individual_name || buyer.name || "", email: buyer.email || "" },
      amount: session.amount_total ?? null,
      currency: session.currency || "usd",
      intent,
      stripe: { session, channel },
      settle: held ? (work) => pay.holds.settle({ ...target, ...work }) : null,
      hold: () => pay.holds.read(target),
      release: (reason) => pay.holds.release({ ...target, reason }),
      async giveBack(reason) {
        if (held && (await pay.holds.release({ ...target, reason }))) return "released";
        await returnPayment(intent, channel, { kind: reason, eventId: meta.eventId, sessionId: session.id });
        return "refunded";
      },
      async returned() {
        const { latest_charge: charge } = await stripe.paymentIntents.retrieve(intent, { expand: ["latest_charge"] }, options);
        return Boolean(charge?.refunded);
      },
      async receipt({ source }) {
        let detailed = session;
        let details = null;
        try {
          detailed = await retrieveCheckoutDetails(session.id, channel);
          details = stripeDetails(detailed, { source, stripeEventId, channel });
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

const fullyRefunded = (record) => record.status === "refunded" || (record.amount > 0 && Number(record.amount_refunded) >= record.amount);

const PAID_OTHERWISE = { ok: false, status: "unpaid", paid: false, error: "This order was already paid another way, so this payment hasn't been charged." };

// An order can have two payments open: its card form, and PayPal beside it. PayPal may only go ahead once the card form can't be
// paid any more, so whichever way a buyer goes, one of the two is charged. True when the card payment was made: that one counts.
async function paidBeside({ id, metadata }, payments) {
  const { beside, besideClosed } = metadata || {};
  if (!beside || besideClosed) return false;
  const [name, ...rest] = beside.split(":");
  const { problem, payment } = await loadPayment(name, rest.join(":"), { closeUnpaid: true });
  if (problem ? !problem.paid : payment.ended) {
    await payments.annotate(id, { besideClosed: true });
    return false;
  }
  await payments.release({ paymentId: id, reason: "paid_otherwise" });
  return true;
}

// How a payment stands. An account we were cut off from can't be charged, and its provider lets the money go by itself.
async function readPayment(record, payments) {
  try {
    return await payments.read(record.id);
  } catch (error) {
    if (error?.code !== "token_missing" || record.status !== "processing") throw error;
    return { status: "closed" };
  }
}

// A Square or PayPal payment. The order is kept in our own ledger, so nothing the provider sends back can change it.
export async function loadGatewayPayment(provider, paymentId, { closeUnpaid = false } = {}) {
  const { label, payments } = pay.gateway(provider);
  const record = await payments.get(paymentId);
  const event = await eventForPayment(record.metadata?.eventId);
  if (!event?.projectId || record.project_id !== event.projectId) {
    return { problem: NOT_MATCHED };
  }

  let now = await readPayment(record, payments);
  // Paid in the same moment it was being closed: carry on with the payment.
  if (now.status === "open" && closeUnpaid && !(await payments.close(paymentId))) now = await payments.read(paymentId);
  if (now.status === "waiting") return { problem: PROCESSING };
  const ended = now.status === "released" || now.status === "failed";
  if (!ended && now.status !== "held" && now.status !== "charged") return { problem: NOT_PAID };
  if (now.status === "held" && (await paidBeside(record, payments))) return { problem: PAID_OTHERWISE };

  return {
    payment: {
      key: record.id,
      meta: record.metadata || {},
      event,
      amount: record.amount,
      currency: record.currency,
      buyer: { name: now.buyer?.name || "", email: now.buyer?.email || "" },
      intent: now.externalId,
      takenBy: label,
      ended,
      settle: now.status === "charged" ? null : (work) => payments.settle({ paymentId, ...work }),
      hold: () => payments.read(paymentId),
      release: (reason) => payments.release({ paymentId, reason }),
      async giveBack(reason) {
        if (now.status !== "charged" && (await payments.release({ paymentId, reason }))) return "released";
        if (!fullyRefunded(await payments.get(paymentId))) await payments.refund({ paymentId, key: `back:${paymentId}`, reason });
        return "refunded";
      },
      returned: async () => fullyRefunded(await payments.get(paymentId)),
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

// `name` is the `pay` part of a payment's return address: a provider, "demo", or the Stripe account that took it.
export function loadPayment(name, id, options = {}) {
  return isGateway(name) ? loadGatewayPayment(name, id, options) : loadStripePayment(id, { ...options, channel: channelFromParam(name) });
}
