import { formatMoney } from "@geiger/pay";

import { sendSuiteEmail } from "@/lib/email/client";
import { REFUSALS } from "@/lib/events/page_access/refusals";
import { notifyPaymentUnfulfilled } from "@/lib/notifications/server";
import { emailShell, escapeHtml, paragraph } from "@/lib/sourcing/email";
import { adminClient } from "@/lib/supabase/admin";

// The two refusals that depend on who is buying. The others were settled before the payment opened, and closing a form later doesn't undo a payment.
const ABOUT_THE_BUYER = new Set(["blocked", "waitlisted"]);

const RETURNED = {
  released: (amount) => `The ${amount} on hold has been let go, so you haven't been charged. If your bank shows it, it disappears within a few days.`,
  refunded: (amount) => `${amount} has been refunded in full. It can take a few days to show on your account.`,
};

// Express Lane learns the buyer's email from the payment form, when the money has already moved. Someone who may not book gets it all back
// and is told why. Null when they may book. Every step can run twice: money goes back once, and the email's key sends it once.
export async function lateRefusal(payment, { name, email }) {
  const { key, meta, event, intent } = payment;
  const { eventId } = meta;
  const { data: code, error } = await adminClient().rpc("booking_refusal", { p_event: eventId, p_email: email, p_kind: "checkout" });
  if (error) throw new Error(`booking_refusal: ${error.message}`);
  if (!intent) throw new Error(`Payment ${key} has nothing to check.`);
  if (!ABOUT_THE_BUYER.has(code)) {
    // Refused earlier and allowed since: that payment has gone back, so it can't buy anything any more.
    if (payment.settle || !(await payment.returned())) return null;
    return { ok: false, paid: true, error: "This payment was refunded, so no tickets were booked. Please order again." };
  }

  let how;
  try {
    how = await payment.giveBack("refused_order");
  } catch (e) {
    await notifyPaymentUnfulfilled({ eventId, sessionId: key, buyerName: name || email, paymentId: intent, provider: payment.takenBy, reason: "they can't book this event, and the automatic refund didn't go through" });
    throw e;
  }
  const reason = REFUSALS[code].error;
  const eventName = event?.name || "this event";
  const amount = typeof payment.amount === "number" ? formatMoney(payment.amount, payment.currency, "en-US") : "Your payment";
  const sent = await sendSuiteEmail({
    template: "events.order_refused",
    to: email,
    subject: `Your order for ${eventName} wasn't booked`,
    html: emailShell({
      eyebrow: event?.organizer || "Geiger Events",
      heading: "We couldn't book your tickets",
      body: [reason, `No tickets were booked for ${eventName}. ${RETURNED[how](amount)}`].map((line) => paragraph(escapeHtml(line))).join(""),
      footer: "Sent by Geiger Events on behalf of the event organiser.",
    }),
    idempotencyKey: `order-refused:${key}`,
  });
  if (!sent?.ok) console.error("[checkout.refused]", key, sent?.error || "email not sent");
  return how === "released"
    ? { ok: false, paid: false, error: `${reason} No tickets were booked, and you haven't been charged.` }
    : { ok: false, paid: true, error: `${reason} No tickets were booked, and we've refunded your payment in full. It can take a few days to show on your account.` };
}
