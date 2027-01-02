// Whether a queued message should still go out. Pure, so the reasons can be tested one by one.

import { eventChanges } from "./copy.js";

// Older than this, the news has gone stale: a scheduler that was off for a week shouldn't send last week's mail.
export const STALE_MS = 48 * 3_600_000;
export const MAX_ATTEMPTS = 5;

// The guest emails update can be applied later than the rest; until then there is no queue and everything here stays quiet.
export const notInstalled = (error) => ["PGRST202", "PGRST205", "42P01", "42883"].includes(error?.code);

const cancelled = (event) => Boolean(event.deleted_at) || event.status === "Cancelled";

// "" to send, otherwise the reason it's skipped.
export function skipReason(mail, { event, registration = null, orders = [], refund = null, now = new Date() }) {
  if (now.getTime() - new Date(mail.send_after).getTime() > STALE_MS) return "too late";
  if (!event) return "event gone";
  const active = orders.filter((o) => !o.cancelled_at && o.status !== "cancelled");
  switch (mail.kind) {
    case "event_cancelled":
      return cancelled(event) ? "" : "event is back on";
    case "order_cancelled":
    case "refund_requested":
    case "refund_declined":
      return "";
    case "refund_processed":
      return refund ? "" : "refund gone";
    default:
  }
  if (cancelled(event)) return "event cancelled";
  if (mail.kind === "event_updated") return eventChanges(mail.ref?.before || {}, event).length ? "" : "changed back";
  if (mail.kind === "event_reminder") {
    const bookings = [...active, ...(["Confirmed", "Checked-in"].includes(registration?.status) ? [registration] : [])];
    if (!bookings.length) return "no longer booked";
    // Someone who booked after the reminder was due has just had their confirmation.
    const due = new Date(mail.ref?.due || 0).getTime();
    return bookings.every((b) => b.created_at && new Date(b.created_at).getTime() > due) && due ? "just booked" : "";
  }
  if (mail.kind.startsWith("registration_") || mail.kind === "waitlist_joined") {
    if (!registration || registration.deleted_at) return "registration gone";
    const expected = { registration_pending: "Pending", registration_declined: "Declined", waitlist_joined: "Waitlisted" }[mail.kind] || "Confirmed";
    if (registration.status !== expected) return "status moved on";
    if (mail.kind === "registration_confirmed") {
      // The ticket email already told anyone who has an order.
      if (active.length) return "covered by the ticket email";
      if (event.metadata?.rsvp?.sendConfirmation === false) return "confirmation emails are off for this event";
    }
    if (mail.kind === "registration_approved") {
      // Their place came with an order, such as a card charged from the waitlist, and that order's ticket email said so.
      const queued = new Date(mail.created_at || mail.send_after).getTime() - 10 * 60_000;
      if (active.some((o) => new Date(o.created_at).getTime() >= queued)) return "covered by the ticket email";
    }
    if (mail.kind === "registration_approved" && mail.ref?.previous === "Waitlisted" && event.metadata?.waitlistRules?.notify === false) {
      return "waitlist emails are off for this event";
    }
  }
  return "";
}

// What the row becomes after a send: { status, last_error, send_after? }.
export function sendOutcome(result, attempts, now = new Date()) {
  if (result.ok) return { status: "sent", last_error: null, sent_at: now.toISOString(), provider_id: result.id || result.providerId || null };
  if (result.skipped) return { status: "skipped", last_error: "switched off in notification settings" };
  const error = String(result.error || "send failed").slice(0, 300);
  if (attempts >= MAX_ATTEMPTS) return { status: "failed", last_error: error };
  return { status: "queued", last_error: error, send_after: new Date(now.getTime() + 2 ** attempts * 60_000).toISOString() };
}
