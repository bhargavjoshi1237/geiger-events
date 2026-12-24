// Who gets the next free place. Pure: events.offer_waitlist_place checks the room again under the event's lock.

const HOUR = 3_600_000;
export const DEFAULT_WAITLIST_RULES = { autoPromote: false, claimWindowHours: 24, notify: true };

// Hours a guest has to claim an offered place; 0 gives the place without asking.
export function claimHours(rules) {
  const hours = Number(rules?.claimWindowHours ?? DEFAULT_WAITLIST_RULES.claimWindowHours);
  return Number.isFinite(hours) && hours > 0 ? Math.min(hours, 24 * 30) : 0;
}

const placeOf = (a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || String(a.createdAt || "").localeCompare(String(b.createdAt || ""));

// The offers to make now: [{ id, expiresAt }], in line order, never more than the open places.
// A party that doesn't fit waits for a bigger gap, and the next one that does fit is offered the place.
// `hold: false` gives every place outright, for guests who could not act on an offer.
export function planOffers({ open, queue, rules, hold = true, now = new Date() }) {
  if (!rules?.autoPromote || !(open > 0 || open === null)) return [];
  const hours = claimHours(rules);
  // A guest who is never told can't claim anything, so a silent promotion gives the place straight away.
  const expiresAt = hold && hours && rules.notify !== false ? new Date(now.getTime() + hours * HOUR).toISOString() : null;
  let left = open === null ? Infinity : open;
  const offers = [];
  for (const guest of [...(queue || [])].sort(placeOf)) {
    const party = Math.max(1, Number(guest.party) || 1);
    if (guest.claimExpiresAt || party > left) continue;
    offers.push({ id: guest.id, expiresAt: guest.hasEmail === false ? null : expiresAt });
    left -= party;
    if (left <= 0) break;
  }
  return offers;
}

// "held", "expired" or "" for a guest who hasn't been offered a place.
export function offerState(registration, now = new Date()) {
  if (registration?.status !== "Waitlisted" || !registration.claimExpiresAt) return "";
  return new Date(registration.claimExpiresAt) > now ? "held" : "expired";
}
