
import { aspectRatio, rotateUnits } from "./geometry.js";
import { seatSales } from "./price_tiers.js";
import { isOnSale, isRestricted } from "./seat_rules.js";
import { rowBlocks } from "./singles.js";

export const ACCESSIBLE_KINDS = new Set(["wheelchair", "companion"]);

export const OFFER_SORTS = [
  { value: "best", label: "Best seats" },
  { value: "price", label: "Lowest price" },
  { value: "section", label: "Section" },
];

function acrossRow(seat, section, ar) {
  const rotation = -(Number(section?.rotation) || 0);
  const cx = ((Number(section?.x) || 0) + (Number(section?.width) || 0) / 2) * ar;
  const cy = (Number(section?.y) || 0) + (Number(section?.height) || 0) / 2;
  return rotateUnits((Number(seat.x) || 0) * ar, Number(seat.y) || 0, cx, cy, rotation).x;
}

export function orderRow(seats, section, aspect = 1) {
  const ar = aspectRatio(aspect);
  return [...(seats || [])].sort((a, b) => acrossRow(a, section, ar) - acrossRow(b, section, ar));
}

// A restricted view costs a row one step of the quality scale the offers list shows.
const RESTRICTED_PENALTY = 0.2;

// Says whether taking a block would leave a chair on its own that another block of the same size there wouldn't.
// It agrees with strandedSeats, but reads the row once, so every block of a long row can be asked about.
function loneSeatCheck(row, section, aspect, isOpen) {
  const spots = new Map();
  for (const block of rowBlocks(row, section, aspect)) {
    let run = [];
    for (const seat of block) {
      if (!isOpen(seat)) {
        run = [];
        continue;
      }
      spots.set(seat.id, { run, at: run.length });
      run.push(seat);
    }
  }
  const minds = (seat) => !ACCESSIBLE_KINDS.has(seat.kind);
  const leavesOne = (run, at, size) => (at === 1 && minds(run[0])) || (run.length - at - size === 1 && minds(run.at(-1)));
  // Starting at the end of the run only fails when one chair is left over, and then there are just two places to start.
  const avoidable = (run, size) => !leavesOne(run, 0, size) || !leavesOne(run, run.length - size, size);

  return (block) => {
    // A block can reach across an aisle, so each side of it is judged on its own.
    for (let i = 0; i < block.length; ) {
      const { run, at } = spots.get(block[i].id);
      const size = Math.min(block.length - i, run.length - at);
      if (leavesOne(run, at, size) && avoidable(run, size)) return true;
      i += size;
    }
    return false;
  };
}

const strandsNobody = () => false;

// The best block of `qty` neighbours: no accessible space if possible, then nobody left alone, then no restricted view, then nearest the middle.
function chooseBlock(runs, qty, place, strands) {
  const middle = (place.size - 1) / 2;
  let best = null;
  let bestCost = Infinity;
  let bestOffset = Infinity;
  for (const run of runs) {
    for (let i = 0; i + qty <= run.length; i += 1) {
      const block = run.slice(i, i + qty);
      const accessible = block.filter((s) => ACCESSIBLE_KINDS.has(s.kind)).length;
      const cost = (accessible * 2 + (strands(block) ? 1 : 0)) * (qty + 1) + block.filter(isRestricted).length;
      const offset = Math.abs(place.get(block[0].id) + (qty - 1) / 2 - middle);
      if (cost < bestCost || (cost === bestCost && offset < bestOffset)) {
        best = block;
        bestCost = cost;
        bestOffset = offset;
      }
    }
  }
  return best;
}

// One offer for each row, or for each price level in a row that mixes them. `tickets` are the ones this buyer may choose.
// With `noSingles`, blocks that leave nobody on their own come first; an offer that can't avoid it is marked `strands`.
export function buildSeatOffers({
  sections = [],
  seats = [],
  taken = null,
  sectionTiers = {},
  levels = [],
  paint = [],
  tickets = [],
  aspect = 1,
  quantity = 1,
  accessibleOnly = false,
  quality = null,
  noSingles = false,
} = {}) {
  const ar = aspectRatio(aspect);
  const isTaken = taken instanceof Set ? (id) => taken.has(id) : () => false;
  const isOpen = (s) => isOnSale(s) && !isTaken(s.id);
  const saleOf = seatSales({ seating: { sectionTiers, levels }, paint, tickets });
  const sectionById = new Map((sections || []).map((s) => [s.id, s]));
  const qty = Math.max(1, Number(quantity) || 1);

  const rows = new Map();
  for (const seat of seats || []) {
    const section = sectionById.get(seat.sectionId);
    if (!section || section.kind === "ga") continue;
    const key = `${seat.sectionId}::${seat.rowLabel}`;
    const group = rows.get(key);
    if (group) group.seats.push(seat);
    else rows.set(key, { key, section, rowLabel: seat.rowLabel, seats: [seat] });
  }

  const offers = [];
  for (const { key, section, rowLabel, seats: rowSeats } of rows.values()) {
    if (!rowSeats.some(saleOf)) continue;
    const ordered = orderRow(rowSeats, section, ar);

    // The row's open chairs by what they sell as, each in runs of neighbours.
    const parts = new Map();
    let previous = null;
    for (const seat of ordered) {
      const usable = isOpen(seat) && (!accessibleOnly || ACCESSIBLE_KINDS.has(seat.kind));
      const sale = usable ? saleOf(seat) : null;
      if (!sale) {
        previous = null;
        continue;
      }
      if (!parts.has(sale.key)) parts.set(sale.key, { sale, runs: [], open: 0 });
      const part = parts.get(sale.key);
      if (part !== previous) part.runs.push([]);
      part.runs.at(-1).push(seat);
      part.open += 1;
      previous = part;
    }
    if (!parts.size) continue;

    const place = new Map(ordered.map((seat, i) => [seat.id, i]));
    const strands = noSingles ? loneSeatCheck(ordered.filter((s) => s.active !== false), section, ar, isOpen) : strandsNobody;
    const score = Number(quality?.[key]?.score) || 0;
    for (const { sale, runs, open } of parts.values()) {
      const block = chooseBlock(runs, qty, place, strands);
      const restricted = Boolean(block?.some(isRestricted));
      const [ticket] = sale.tickets;
      offers.push({
        id: sale.level ? `${key}::${sale.level.id}` : key,
        quality: restricted ? Math.max(0, score - RESTRICTED_PENALTY) : score,
        restricted,
        accessible: Boolean(block?.some((s) => ACCESSIBLE_KINDS.has(s.kind))),
        strands: Boolean(block && strands(block)),
        sectionId: section.id,
        sectionName: section.name || "Section",
        rowLabel,
        level: sale.level,
        ticketId: ticket.id,
        // Every ticket the row can be bought with; `ticketId` is the one it starts on.
        ticketIds: sale.tickets.map((t) => String(t.id)),
        ticketName: ticket.name || "",
        price: sale.low,
        several: sale.several,
        available: open,
        fits: Boolean(block),
        seatIds: block ? block.map((s) => s.id) : [],
        seatLabels: block ? block.map((s) => s.seatLabel) : [],
      });
    }
  }

  return offers;
}

function naturally(a, b) {
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

const byQuality = (a, b) => (Number(b.quality) || 0) - (Number(a.quality) || 0);
const byView = (a, b) => Number(Boolean(a.restricted)) - Number(Boolean(b.restricted));
const byLabel = (a, b) =>
  naturally(a.sectionName, b.sectionName) || naturally(a.rowLabel, b.rowLabel);

export function sortOffers(offers = [], mode = "price") {
  const list = [...offers];
  if (mode === "section") {
    list.sort(byLabel);
    return list;
  }
  if (mode === "best") {
    list.sort((a, b) => byQuality(a, b) || a.price - b.price || byView(a, b) || byLabel(a, b));
    return list;
  }
  list.sort((a, b) => a.price - b.price || byQuality(a, b) || byView(a, b) || byLabel(a, b));
  return list;
}

// The row to put forward, never one that leaves a lone seat. Accessible spaces are only suggested when no other row fits.
export function suggestOffer(offers = []) {
  const fitting = sortOffers(offers.filter((o) => o.fits && !o.strands), "best");
  return fitting.find((o) => !o.accessible) || fitting[0] || null;
}

export function offerPriceRange(offers = []) {
  if (!offers.length) return { min: 0, max: 0 };
  let min = Infinity;
  let max = -Infinity;
  for (const offer of offers) {
    if (offer.price < min) min = offer.price;
    if (offer.price > max) max = offer.price;
  }
  return { min, max };
}

export function filterOffers(offers = [], { maxPrice = null, fittingOnly = false } = {}) {
  return offers.filter((offer) => {
    if (fittingOnly && !offer.fits) return false;
    if (maxPrice !== null && offer.price > maxPrice) return false;
    return true;
  });
}
