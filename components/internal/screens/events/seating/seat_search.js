import { seatName } from "./selection.js";

// Finds a seat by who has it, or by its name typed any usual way: "Orchestra F12", "orch row F seat 12", "101 4-12".

const FILLER = new Set(["row", "seat", "seats", "section", "sec"]);
const natural = new Intl.Collator(undefined, { numeric: true }).compare;

const tokens = (text) =>
  String(text ?? "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !FILLER.has(word));
const compact = (text) => tokens(text).join("");

const push = (map, key, seat) => (map.has(key) ? map.get(key).push(seat) : map.set(key, [seat]));

export function buildSeatSearch(index, assignments = []) {
  const byPair = new Map();
  const byPlace = new Map();
  for (const seat of index.seatById.values()) {
    const row = compact(seat.rowLabel);
    const label = compact(seat.seatLabel);
    push(byPair, `${row}|${label}`, seat);
    push(byPlace, row + label, seat);
  }
  const people = [];
  for (const a of assignments) {
    const seat = a.status !== "blocked" && index.seatById.get(a.seatId);
    if (!seat) continue;
    const text = [a.attendeeName, a.attendeeEmail, a.order?.name, a.order?.email].filter(Boolean).join("\n").toLowerCase();
    people.push({ seat, text, name: seatName(index, seat) });
  }
  people.sort((a, b) => natural(a.name, b.name));
  const sections = new Map(index.sections.map((s) => [s.id, compact(s.name)]));
  return { index, byPair, byPlace, people, sections };
}

// 0 is the section itself, 1 and 2 a part of its name, 3 no section typed; null is another section.
function sectionRank(name, typed) {
  if (!typed) return 3;
  if (name === typed) return 0;
  if (name.startsWith(typed)) return 1;
  return name.includes(typed) ? 2 : null;
}

function findPlaces(search, query) {
  const words = tokens(query);
  const ranks = new Map();
  for (let split = Math.max(0, words.length - 2); split < words.length; split += 1) {
    const typed = words.slice(0, split).join("");
    const rest = words.slice(split);
    const seats = rest.length === 2 ? search.byPair.get(rest.join("|")) : search.byPlace.get(rest[0]);
    for (const seat of seats || []) {
      const rank = sectionRank(search.sections.get(seat.sectionId) || "", typed);
      if (rank != null && rank < (ranks.get(seat) ?? Infinity)) ranks.set(seat, rank);
    }
  }
  return [...ranks]
    .sort((a, b) => a[1] - b[1] || natural(seatName(search.index, a[0]), seatName(search.index, b[0])))
    .map(([seat]) => seat);
}

// The seats that match, places before people, and how many more there were than `limit`.
export function findSeats(search, query, limit = 20) {
  const text = String(query ?? "").trim().toLowerCase();
  if (!text) return { seats: [], more: 0 };
  const found = new Set(findPlaces(search, text));
  if (text.length > 1) for (const person of search.people) if (person.text.includes(text)) found.add(person.seat);
  const seats = [...found];
  return { seats: seats.slice(0, limit), more: Math.max(0, seats.length - limit) };
}
