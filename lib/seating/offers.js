
import { aspectRatio, rotateUnits } from "./geometry.js";
import { isOnSale, isRestricted } from "./seat_rules.js";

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

// The best block of `qty` neighbours in a row: no accessible space if possible, then no restricted view, then nearest the middle.
function chooseBlock(runs, qty, row) {
  const place = new Map(row.map((seat, i) => [seat.id, i]));
  const middle = (row.length - 1) / 2;
  let best = null;
  let bestCost = Infinity;
  let bestOffset = Infinity;
  for (const run of runs) {
    for (let i = 0; i + qty <= run.length; i += 1) {
      const block = run.slice(i, i + qty);
      const accessible = block.filter((s) => ACCESSIBLE_KINDS.has(s.kind)).length;
      const cost = accessible * (qty + 1) + block.filter(isRestricted).length;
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

export function buildSeatOffers({
  sections = [],
  seats = [],
  taken = null,
  sectionTiers = {},
  tickets = [],
  aspect = 1,
  quantity = 1,
  accessibleOnly = false,
  quality = null,
} = {}) {
  const ar = aspectRatio(aspect);
  const isTaken = taken instanceof Set ? (id) => taken.has(id) : () => false;
  const ticketById = new Map((tickets || []).map((t) => [String(t.id), t]));
  const sectionById = new Map((sections || []).map((s) => [s.id, s]));
  const qty = Math.max(1, Number(quantity) || 1);

  const rows = new Map();
  for (const seat of seats || []) {
    const section = sectionById.get(seat.sectionId);
    if (!section || section.kind === "ga") continue;
    const key = `${seat.sectionId}::${seat.rowLabel}`;
    const group = rows.get(key);
    if (group) group.seats.push(seat);
    else rows.set(key, { section, rowLabel: seat.rowLabel, seats: [seat] });
  }

  const offers = [];
  for (const group of rows.values()) {
    const ticketId = sectionTiers?.[group.section.id];
    const ticket = ticketId == null ? null : ticketById.get(String(ticketId));
    if (!ticket) continue;

    const ordered = orderRow(group.seats, group.section, ar);
    const usable = (s) =>
      isOnSale(s) && !isTaken(s.id) && (!accessibleOnly || ACCESSIBLE_KINDS.has(s.kind));

    const runs = [[]];
    let open = 0;
    for (const seat of ordered) {
      if (!usable(seat)) {
        runs.push([]);
        continue;
      }
      open += 1;
      runs.at(-1).push(seat);
    }
    if (open === 0) continue;

    const block = chooseBlock(runs, qty, ordered);
    const restricted = Boolean(block?.some(isRestricted));
    const key = `${group.section.id}::${group.rowLabel}`;
    const score = Number(quality?.[key]?.score) || 0;
    offers.push({
      id: key,
      quality: restricted ? Math.max(0, score - RESTRICTED_PENALTY) : score,
      restricted,
      accessible: Boolean(block?.some((s) => ACCESSIBLE_KINDS.has(s.kind))),
      sectionId: group.section.id,
      sectionName: group.section.name || "Section",
      rowLabel: group.rowLabel,
      ticketId,
      ticketName: ticket.name || "",
      price: Number(ticket.price) || 0,
      available: open,
      fits: Boolean(block),
      seatIds: block ? block.map((s) => s.id) : [],
      seatLabels: block ? block.map((s) => s.seatLabel) : [],
    });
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

// The row to put forward. Accessible spaces are only suggested when no other row fits.
export function suggestOffer(offers = []) {
  const fitting = sortOffers(offers.filter((o) => o.fits), "best");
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
