import { eventLevels, seatPricing } from "../../../../../lib/seating/levels.js";

// What each seat is doing at this event: its status, hold, price level and tickets, with the counts the panels show.

export const isFree = (status) => status === "open" || status === "house" || status === "held";

export const STATUS_WORDS = {
  open: "open",
  house: "house seat, not sold to the public",
  held: "held off sale",
  sold: "sold",
  given: "given away",
  checkout: "in someone's checkout",
};

export function eventHolds(seating) {
  return (Array.isArray(seating?.holds) ? seating.holds : [])
    .filter((hold) => hold?.id)
    .map((hold) => ({ id: String(hold.id), name: hold.name || "Hold", color: hold.color || "#30a890" }));
}

export const personOf = (assignment) =>
  assignment?.attendeeName || assignment?.order?.name || assignment?.order?.email || assignment?.attendeeEmail || "this guest";
// Tickets go to the order's own address.
export const emailOf = (assignment) => assignment?.order?.email || assignment?.attendeeEmail || "";

// A seat the storefront calls taken without an assignment behind it is in a buyer's checkout.
export function seatStatus(seat, assignment, taken) {
  if (assignment) {
    if (assignment.status === "blocked") return "held";
    return assignment.status === "comp" ? "given" : "sold";
  }
  if (taken?.has(seat.id)) return "checkout";
  return seat.kind === "house" ? "house" : "open";
}

const emptyCounts = () => ({ open: 0, house: 0, held: 0, sold: 0, given: 0, checkout: 0, total: 0 });

export const PLAIN_HOLD = "";
export const NOT_FOR_SALE = "";

export function seatFacts({ index, assignments = [], taken = new Set(), paint = [], seating = {}, tickets = [] }) {
  const levels = eventLevels(seating);
  const holds = eventHolds(seating);
  const holdById = new Map(holds.map((hold) => [hold.id, hold]));
  const { levelOf, ticketIdsOf } = seatPricing({ seating, paint, tickets });
  const bySeat = new Map(assignments.map((a) => [a.seatId, a]));

  const statusById = new Map();
  const counts = emptyCounts();
  const sectionCounts = new Map();
  // Per level and per plain ticket: how many seats it covers, and how many of those are sold.
  const levelCounts = new Map(levels.map((level) => [level.id, { seats: 0, sold: 0 }]));
  const plainCounts = new Map();
  const seatsByHold = new Map([[PLAIN_HOLD, []], ...holds.map((hold) => [hold.id, []])]);
  // How many seats of each section are in each level, or in none ("").
  const sectionLevels = new Map();
  // The ticket a section sells where no level covers it.
  const sectionTicket = new Map();

  for (const seat of index.seatById.values()) {
    const assignment = bySeat.get(seat.id);
    const status = seatStatus(seat, assignment, taken);
    statusById.set(seat.id, status);
    if (!sectionCounts.has(seat.sectionId)) sectionCounts.set(seat.sectionId, emptyCounts());
    for (const tally of [counts, sectionCounts.get(seat.sectionId)]) {
      tally[status] += 1;
      tally.total += 1;
    }
    if (status === "held") seatsByHold.get(holdById.has(assignment.holdId) ? assignment.holdId : PLAIN_HOLD).push(seat);

    const level = levelOf(seat);
    const plain = level ? null : ticketIdsOf(seat)[0] ?? NOT_FOR_SALE;
    if (!level) sectionTicket.set(seat.sectionId, plain);
    if (!level && !plainCounts.has(plain)) plainCounts.set(plain, { seats: 0, sold: 0 });
    const covered = level ? levelCounts.get(level.id) : plainCounts.get(plain);
    covered.seats += 1;
    if (status === "sold") covered.sold += 1;

    if (!sectionLevels.has(seat.sectionId)) sectionLevels.set(seat.sectionId, new Map());
    const spread = sectionLevels.get(seat.sectionId);
    spread.set(level?.id ?? "", (spread.get(level?.id ?? "") || 0) + 1);
  }

  return {
    levels,
    holds,
    counts,
    sectionCounts,
    levelCounts,
    plainCounts,
    seatsByHold,
    sectionLevels,
    sectionTicket,
    levelOf,
    ticketIdsOf,
    statusOf: (seat) => statusById.get(seat?.id) || "open",
    assignmentOf: (seat) => bySeat.get(seat?.id) || null,
    // The named hold a held seat is under; null for a plain hold, or a seat that isn't held.
    holdOf: (seat) => holdById.get(bySeat.get(seat?.id)?.holdId) || null,
  };
}

// The level most of a section's seats are in, or null when most have none.
export function mainLevel(facts, sectionId) {
  let best = ["", 0];
  for (const entry of facts.sectionLevels.get(sectionId) || []) if (entry[1] > best[1]) best = entry;
  return facts.levels.find((level) => level.id === best[0]) || null;
}

export const seatsWord = (n) => `${n.toLocaleString("en-US")} ${n === 1 ? "seat" : "seats"}`;

// Where a deleted level's seats go, in words: "240 seats go back to Adult. 12 seats won't be for sale."
export function fallbackText({ index, seating, paint, tickets, levelId }) {
  const before = seatPricing({ seating, paint, tickets });
  const after = seatPricing({
    seating: { ...seating, levels: eventLevels(seating).filter((level) => level.id !== levelId) },
    paint,
    tickets,
  });
  const names = new Map((tickets || []).map((t) => [String(t.id), t.name || "Untitled ticket"]));
  const groups = new Map();
  for (const seat of index.seatById.values()) {
    if (before.levelOf(seat)?.id !== levelId) continue;
    const next = after.levelOf(seat);
    const ticket = names.get(after.ticketIdsOf(seat)[0]);
    const to = next ? `go back to the ${next.name} level` : ticket ? `go back to ${ticket}, their section's ticket` : "won't be for sale, because their section has no ticket";
    groups.set(to, (groups.get(to) || 0) + 1);
  }
  return [...groups]
    .sort((a, b) => b[1] - a[1])
    .map(([to, n]) => `${seatsWord(n)} ${n === 1 ? to.replace(/^go /, "goes ").replace("their", "its") : to}.`)
    .join(" ");
}

// Why some of a choice wasn't held. `sold` and `checkout` are what the map showed; when they don't add up, a seat changed hands since.
export function skippedText(skipped, { sold = 0, checkout = 0 } = {}) {
  if (!skipped) return "";
  const were = skipped === 1 ? "was" : "were";
  if (sold + checkout !== skipped) return `${seatsWord(skipped)} ${were} skipped: sold or in someone's checkout.`;
  const why = [sold ? `${sold.toLocaleString("en-US")} sold or given away` : "", checkout ? `${checkout.toLocaleString("en-US")} in someone's checkout` : ""];
  return `${seatsWord(skipped)} ${were} skipped: ${why.filter(Boolean).join(", ")}.`;
}
