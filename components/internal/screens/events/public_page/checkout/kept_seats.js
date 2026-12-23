// The seats and tickets of an order that has gone to Stripe, so a buyer who comes back without paying still has them.
const KEY = "geiger.keptSeats";

export function keepSeats(eventId, seatSel) {
  try {
    const sections = (seatSel.sections || []).map(({ id, name }) => ({ id, name }));
    window.sessionStorage.setItem(KEY, JSON.stringify({ eventId, seatSel: { ...seatSel, sections } }));
  } catch {
    // Without sessionStorage the buyer picks again.
  }
}

// Null once their hold has ended.
export function keptSeats(eventId) {
  try {
    const { eventId: keptFor, seatSel } = JSON.parse(window.sessionStorage.getItem(KEY)) || {};
    const live = keptFor === eventId && seatSel?.seatIds?.length > 0 && new Date(seatSel.expiresAt).getTime() > Date.now();
    return live ? seatSel : null;
  } catch {
    return null;
  }
}

export function forgetKeptSeats() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
}
