import { formatMoney } from "@geiger/pay";

import { sendSuiteEmail } from "@/lib/email/client";
import { REFUSALS } from "@/lib/events/page_access/refusals";
import { notifyPaymentUnfulfilled } from "@/lib/notifications/server";
import { returnPayment } from "@/lib/pay/return_payment";
import { stripeForChannel } from "@/lib/pay/server";
import { emailShell, escapeHtml, paragraph } from "@/lib/sourcing/email";
import { adminClient } from "@/lib/supabase/admin";

// The two refusals that depend on who is buying. The others were settled before Stripe opened, and closing a form later doesn't undo a payment.
const ABOUT_THE_BUYER = new Set(["blocked", "waitlisted"]);

async function wasRefunded(intent, channel) {
  const { stripe, options } = stripeForChannel(channel);
  const payment = await stripe.paymentIntents.retrieve(intent, { expand: ["latest_charge"] }, options);
  return Boolean(payment.latest_charge?.refunded);
}

// Express Lane learns the buyer's email from Stripe, when the card has already been charged. Someone who may not book gets it all back and is
// told why. Null when they may book. Every step can run twice: Stripe refunds a payment once, and the email's key sends it once.
export async function lateRefusal({ session, channel, eventId, event, name, email }) {
  const { data: code, error } = await adminClient().rpc("booking_refusal", { p_event: eventId, p_email: email, p_kind: "checkout" });
  if (error) throw new Error(`booking_refusal: ${error.message}`);
  const intent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!intent) throw new Error(`Session ${session.id} has no payment to check.`);
  if (!ABOUT_THE_BUYER.has(code)) {
    // Refused earlier and allowed since: that payment has gone back, so it can't buy anything any more.
    return (await wasRefunded(intent, channel)) ? { ok: false, paid: true, error: "This payment was refunded, so no tickets were booked. Please order again." } : null;
  }

  try {
    await returnPayment(intent, channel, { kind: "refused_order", eventId, sessionId: session.id });
  } catch (e) {
    await notifyPaymentUnfulfilled({ eventId, sessionId: session.id, buyerName: name || email, paymentId: intent, reason: "they can't book this event, and the automatic refund didn't go through" });
    throw e;
  }
  const reason = REFUSALS[code].error;
  const eventName = event?.name || "this event";
  const amount = typeof session.amount_total === "number" ? formatMoney(session.amount_total, session.currency, "en-US") : "Your payment";
  const sent = await sendSuiteEmail({
    template: "events.order_refused",
    to: email,
    subject: `Your order for ${eventName} wasn't booked`,
    html: emailShell({
      eyebrow: event?.organizer || "Geiger Events",
      heading: "We couldn't book your tickets",
      body: [reason, `No tickets were booked for ${eventName}. ${amount} has been refunded in full. It can take a few days to show on your card.`].map((line) => paragraph(escapeHtml(line))).join(""),
      footer: "Sent by Geiger Events on behalf of the event organiser.",
    }),
    idempotencyKey: `order-refused:${session.id}`,
  });
  if (!sent?.ok) console.error("[checkout.refused]", session.id, sent?.error || "email not sent");
  return { ok: false, paid: true, error: `${reason} No tickets were booked, and we've refunded your payment in full. It can take a few days to show on your card.` };
}
