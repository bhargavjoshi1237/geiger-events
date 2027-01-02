import { chairNote, gather, seatNumbers } from "../../../../lib/seating/seat_rules.js";

// What the buyer's picker and the box office say about a chair and its note.

export const ownNote = (seat) => String(seat?.note || "").trim();

// A chair's note inside a longer label: "restricted view: Pillar on the left", "Extra legroom", or "".
export const noteInLabel = (seat) => chairNote(seat).replace(/^Restricted view/, "restricted view");

// The notes on the chairs one row's offer would pick: "Pillar on the left (seat 12) · Extra legroom (seat 13)".
// The offer's own badge says "Restricted view", so this doesn't.
export function offerNote(seats) {
  return gather(seats, ownNote)
    .map(([text, chairs]) => (chairs.length === seats.length ? text : `${text} (${seatNumbers(chairs)})`))
    .join(" · ");
}
