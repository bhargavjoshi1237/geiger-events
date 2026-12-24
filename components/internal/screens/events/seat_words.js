import { chairNote, gather, seatNumbers } from "../../../../lib/seating/seat_rules.js";

// What the buyer's picker and the box office say about a chair and its note.

const STATE_WORDS = {
  accessible: "accessible space",
  filtered: "hidden by the accessible filter",
  unavailable: "not on sale",
};

export const ownNote = (seat) => String(seat?.note || "").trim();

// A chair's note inside a longer label: "restricted view: Pillar on the left", "Extra legroom", or "".
export const noteInLabel = (seat) => chairNote(seat).replace(/^Restricted view/, "restricted view");

// What a chair is, then what to know about it. The note says "restricted view" itself, so that state adds no words of its own.
export function chairWords(seat, state) {
  return [state === "restricted" ? "" : STATE_WORDS[state] ?? state, noteInLabel(seat)].filter(Boolean);
}

// The notes on the chairs one row's offer would pick: "Pillar on the left (seat 12) · Extra legroom (seat 13)".
// The offer's own badge says "Restricted view", so this doesn't.
export function offerNote(seats) {
  return gather(seats, ownNote)
    .map(([text, chairs]) => (chairs.length === seats.length ? text : `${text} (${seatNumbers(chairs)})`))
    .join(" · ");
}
