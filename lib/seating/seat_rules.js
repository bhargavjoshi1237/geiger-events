import { seatSummary } from "./seat_labels.js";

// What the public may buy from a seat map, and how a chair is described before it's bought.

// hold_seats refuses a longer list than this.
export const MAX_HELD_SEATS = 50;

// House seats are the organiser's to give out, and an inactive chair isn't there at all.
export const isOnSale = (seat) => Boolean(seat) && seat.kind !== "house" && seat.active !== false;

export const isRestricted = (seat) => seat?.kind === "obstructed";

// The longest note a chair can carry; the database refuses a longer one.
export const MAX_NOTE = 120;

// What one chair says about itself: "Restricted view: Pillar on the left", "Extra legroom", or "".
export function chairNote(seat) {
  const note = String(seat?.note || "").trim();
  if (!isRestricted(seat)) return note;
  const why = note.replace(/^restricted view\b[\s:,.–-]*/i, "");
  return why ? `Restricted view: ${why}` : "Restricted view";
}

// Chairs by what `say` tells about them, leaving out the ones with nothing to tell.
export function gather(seats, say) {
  const said = new Map();
  for (const seat of seats) {
    const text = say(seat);
    if (text) said.set(text, [...(said.get(text) || []), seat]);
  }
  return [...said];
}

export const seatNumbers = (chairs) => `seat${chairs.length === 1 ? "" : "s"} ${chairs.map((s) => s.seatLabel).join(", ")}`;

// "row F seats 12, 13; row G seat 1", each with its section in front when `names` has it.
function places(chairs, names) {
  const rows = new Map();
  for (const seat of chairs) {
    const key = `${seat.sectionId}::${seat.rowLabel}`;
    rows.set(key, [...(rows.get(key) || []), seat]);
  }
  return [...rows.values()]
    .map((row) => {
      const name = names.get(row[0].sectionId);
      return `${name ? `sec ${name} ` : ""}row ${row[0].rowLabel} ${seatNumbers(row)}`;
    })
    .join("; ");
}

// What to know about the chosen chairs: a line for each different note, restricted views first, naming the chairs when it's only some of them.
export function noteLines(seats, sections = []) {
  const several = new Set(seats.map((seat) => seat.sectionId)).size > 1;
  const names = new Map(several ? sections.map((s) => [s.id, s.name]) : []);
  return gather(seats, chairNote)
    .map(([text, chairs]) => {
      const restricted = chairs.some(isRestricted);
      if (chairs.length === seats.length) return { restricted, text };
      const where = places(chairs, names);
      return { restricted, text: text === "Restricted view" ? `${text}: ${where}` : `${text} (${where})` };
    })
    .sort((a, b) => Number(b.restricted) - Number(a.restricted));
}

// The same as one line, for places with no room for a list; "" when there's nothing to say.
export const restrictedNote = (seats) => noteLines((seats || []).filter(Boolean)).map((line) => line.text).join("; ");

// "Sec A · Row F · Seats 12, 13" for chairs off the map.
export function seatLine(seats, sections) {
  const names = new Map((sections || []).map((s) => [s.id, s.name]));
  return seatSummary(
    (seats || []).map((s) => ({ section: names.get(s.sectionId) ?? "", row: s.rowLabel, seat: s.seatLabel })),
  );
}
