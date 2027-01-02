import { scanQuery } from "./scan.js";

// Self check-in: what a guest's code means and what they are told. Used by the guest page and its route; the rules live in events.self_checkin.

export const POSTER_PURPOSE = "selfcheckin";
export const TICKET_NUMBER = /^[0-9A-F]{8}$/;

export const cleanNumber = (value) => String(value ?? "").replace(/[^0-9A-Za-z]/g, "").toUpperCase().slice(0, 32);

// A typed box or a scan → { ticket } for a full code, { number } for the 8-character number printed on a ticket, or null.
export function guestCode(text) {
  const { id } = scanQuery(text);
  if (id) return { ticket: id };
  const number = cleanNumber(text);
  return TICKET_NUMBER.test(number) ? { number } : null;
}

const STAFF = "Please see a member of staff.";
const REFUSALS = {
  poster: "Scan the self check-in poster at the entrance to open this page.",
  not_found: `That code isn't a ticket for this event. ${STAFF}`,
  no_match: "We couldn't find a ticket with that number and email. Check both, or see a member of staff.",
  code_needed: "Scan the QR code on your ticket to check in.",
  live_code: `That code is out of date. Open the ticket in your account and use the code it shows now. ${STAFF}`,
  self_off: `Self check-in is closed. ${STAFF}`,
  check_id: "Your ID has to be checked at this event, so please go to a member of staff.",
  early: "Self check-in opens on the day of the event.",
  over: "This event is over, so check-in is closed.",
  busy: "Too many tries. Wait a few minutes, or see a member of staff.",
  cancelled: `This ticket was cancelled. ${STAFF}`,
  refunded: `This ticket was refunded. ${STAFF}`,
  waitlisted: `You're still on the waitlist. ${STAFF}`,
  pending: `Your registration is waiting for approval. ${STAFF}`,
  declined: `This registration wasn't approved. ${STAFF}`,
  transferred: "This code was replaced when the ticket was passed on or reissued. Use the newest ticket in your email or account.",
  no_zone_access: `Your ticket doesn't include this area. ${STAFF}`,
  no_reentry: `This ticket was already used, and this event doesn't allow coming back in. ${STAFF}`,
  capacity: `The venue is full right now. ${STAFF}`,
  failed: `We couldn't check you in. Try again, or see a member of staff.`,
};

export const selfRefusal = (reason) => REFUSALS[reason] || REFUSALS.failed;

// The database's answer → what the guest's phone gets: { ok, already, reason, name, party, paymentDue, seats }.
export function selfAnswer(result) {
  if (!result) return { ok: false, reason: "failed" };
  const seen = { name: result.name || "", party: Number(result.party) || 1, seats: Array.isArray(result.seats) ? result.seats : [] };
  if (result.ok) return { ok: true, already: false, paymentDue: !!result.paymentDue, ...seen };
  if (result.already && result.reason !== "no_reentry") return { ok: true, already: true, paymentDue: false, ...seen };
  return { ok: false, reason: result.capacity ? "capacity" : result.reason || "failed" };
}
