import { callJson } from "@/lib/messaging/post_json";

// The public sponsor page's calls for buying a package. The browser remembers the last hold it made, so pressing Buy again gives that one up.

const keyOf = (eventId) => `sponsor-hold:${eventId}`;

function lastHold(eventId) {
  try {
    return window.sessionStorage.getItem(keyOf(eventId)) || "";
  } catch {
    return "";
  }
}

function rememberHold(eventId, id) {
  try {
    window.sessionStorage.setItem(keyOf(eventId), id);
  } catch {
    // Storage is off in this browser; the hold then runs out by itself.
  }
}

/** Holds the package and answers { url } of Stripe's page, or { error } with a sentence to show. */
export async function buySponsorship(eventId, { spotId, values, consent, fax }) {
  const result = await callJson(`/e/${eventId}/sponsor/buy`, { body: { spotId, values, consent, fax, replaces: lastHold(eventId) } });
  if (result.id) rememberHold(eventId, result.id);
  return result;
}

/** { status, spotName } of a purchase, or { error }. */
export const sponsorshipStatus = (eventId, id) => callJson(`/e/${eventId}/sponsor/buy?order=${encodeURIComponent(id)}`, { method: "GET" });
