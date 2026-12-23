import { seatSummary } from "./seat_labels.js";

// What the public may buy from a seat map, and how a chair is described before it's bought.

// hold_seats refuses a longer list than this.
export const MAX_HELD_SEATS = 50;

// House seats are the organiser's to give out, and an inactive chair isn't there at all.
export const isOnSale = (seat) => Boolean(seat) && seat.kind !== "house" && seat.active !== false;

export const isRestricted = (seat) => seat?.kind === "obstructed";

// "Restricted view", naming the seats when it's only some of them; "" when it's none.
export function restrictedNote(seats) {
  const list = (seats || []).filter(Boolean);
  const affected = list.filter(isRestricted);
  if (!affected.length) return "";
  if (affected.length === list.length) return "Restricted view";
  return `Restricted view: ${affected.map((s) => `row ${s.rowLabel} seat ${s.seatLabel}`).join(", ")}`;
}

// "Sec A · Row F · Seats 12, 13" for chairs off the map.
export function seatLine(seats, sections) {
  const names = new Map((sections || []).map((s) => [s.id, s.name]));
  return seatSummary(
    (seats || []).map((s) => ({ section: names.get(s.sectionId) ?? "", row: s.rowLabel, seat: s.seatLabel })),
  );
}
