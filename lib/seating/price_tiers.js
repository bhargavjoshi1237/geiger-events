import { eventLevels, seatPricing } from "./levels.js";
import { isOnSale } from "./seat_rules.js";

export const PRICE_SCALE = [
  { key: "p1", fill: "bg-rose-400/15", stroke: "border-rose-400/40", dot: "bg-rose-400", hex: "#fb7185" },
  { key: "p2", fill: "bg-amber-400/15", stroke: "border-amber-400/40", dot: "bg-amber-400", hex: "#fbbf24" },
  { key: "p3", fill: "bg-violet-400/15", stroke: "border-violet-400/40", dot: "bg-violet-400", hex: "#a78bfa" },
  { key: "p4", fill: "bg-sky-400/15", stroke: "border-sky-400/40", dot: "bg-sky-400", hex: "#38bdf8" },
  { key: "p5", fill: "bg-teal-400/15", stroke: "border-teal-400/40", dot: "bg-teal-400", hex: "#2dd4bf" },
  { key: "p6", fill: "bg-emerald-400/15", stroke: "border-emerald-400/40", dot: "bg-emerald-400", hex: "#34d399" },
  // Appended, not reordered: an arena routinely prices in more than six bands
  // (level x side), and everything past the end of this scale used to collapse
  // into one indistinguishable colour. Maps with six bands or fewer are unchanged.
  { key: "p7", fill: "bg-indigo-400/15", stroke: "border-indigo-400/40", dot: "bg-indigo-400", hex: "#818cf8" },
  { key: "p8", fill: "bg-fuchsia-400/15", stroke: "border-fuchsia-400/40", dot: "bg-fuchsia-400", hex: "#e879f9" },
  { key: "p9", fill: "bg-lime-400/15", stroke: "border-lime-400/40", dot: "bg-lime-400", hex: "#a3e635" },
];

// The colour of a seat you can buy where the organiser hasn't painted price levels: readable on a dark and a light map, with white text on it.
export const OPEN_COLOR = "#2e6bf3";
const OPEN = { key: "open", hex: OPEN_COLOR };

// Prices beside an organiser's own price levels, dearest first: one sweep from gold to teal, with neighbours checked apart for colour-blind buyers too.
const SEAT_SCALE = ["#d8a524", "#ba5000", "#fe6975", "#974683", "#b784c4", "#625ada", "#60a4fe", "#0175a1", "#05c0ad"].map(
  (hex, i) => ({ key: `s${i + 1}`, hex }),
);

export const UNPRICED = {
  key: "none",
  fill: "bg-surface-strong",
  stroke: "border-border",
  dot: "bg-border-strong",
  hex: "#6b7280",
};

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(String(hex).slice(i, i + 2), 16) || 0);

// The scale without the colours that could be mistaken for one of these; if that leaves none, all of it.
function scaleApartFrom(colors) {
  const taken = colors.map(rgb);
  const apart = SEAT_SCALE.filter(({ hex }) => taken.every((other) => Math.hypot(...rgb(hex).map((n, i) => n - other[i])) > 75));
  return apart.length ? apart : SEAT_SCALE;
}

export function buildPriceBands(items = [], priceOf = () => null, nameOf = null, scale = PRICE_SCALE) {
  const priceById = {};
  const prices = new Set();

  for (const item of items || []) {
    const price = priceOf(item);
    if (price === null || price === undefined) continue;
    const value = Number(price) || 0;
    priceById[item.id] = value;
    prices.add(value);
  }

  const ordered = [...prices].sort((a, b) => b - a);
  const bandByPrice = new Map();
  ordered.forEach((price, i) => bandByPrice.set(price, scale[Math.min(i, scale.length - 1)]));

  const colorById = {};
  const counts = new Map();
  const namesByPrice = new Map();

  for (const item of items || []) {
    const price = priceById[item.id];
    if (price === undefined) {
      colorById[item.id] = UNPRICED;
      continue;
    }
    colorById[item.id] = bandByPrice.get(price);
    counts.set(price, (counts.get(price) || 0) + 1);

    const name = nameOf?.(item);
    if (name) {
      if (!namesByPrice.has(price)) namesByPrice.set(price, new Set());
      namesByPrice.get(price).add(name);
    }
  }

  const legend = ordered.map((price) => {
    const names = namesByPrice.get(price);
    return {
      ...bandByPrice.get(price),
      price,
      sections: counts.get(price) || 0,
      label: names?.size === 1 ? [...names][0] : "",
    };
  });

  return { colorById, priceById, legend };
}

export function buildPriceTiers(sections = [], sectionMap = {}, tickets = [], scale = PRICE_SCALE) {
  const ticketById = new Map();
  for (const ticket of tickets || []) ticketById.set(ticket.id, ticket);
  const ticketFor = (section) => ticketById.get(sectionMap?.[section.id]);

  const { colorById, priceById, legend } = buildPriceBands(
    sections,
    (section) => {
      const ticket = ticketFor(section);
      return ticket ? Number(ticket.price) || 0 : null;
    },
    (section) => ticketFor(section)?.name || "",
    scale,
  );

  return { colorBySectionId: colorById, priceBySectionId: priceById, legend };
}

// Answers what one chair can be sold as: { key, level, tickets, low, several }, or null when none of `tickets` sells it.
// Chairs that sell alike share one answer, so asking about every chair of an arena stays cheap.
export function seatSales({ seating, paint = [], tickets = [] } = {}) {
  const { levelOf, ticketIdsOf } = seatPricing({ seating, paint, tickets: tickets || [] });
  const ticketById = new Map((tickets || []).map((ticket) => [String(ticket.id), ticket]));
  const known = new Map();
  return (seat) => {
    const level = levelOf(seat);
    const key = level ? `level:${level.id}` : `section:${seat?.sectionId}`;
    if (!known.has(key)) {
      const own = ticketIdsOf(seat).map((id) => ticketById.get(id));
      const prices = own.map((ticket) => Number(ticket.price) || 0);
      const low = Math.min(...prices);
      known.set(key, own.length ? { key, level, tickets: own, low, several: Math.max(...prices) > low } : null);
    }
    return known.get(key);
  };
}

// The ticket one chair is sold under: the buyer's choice when the chair offers it, else the first it offers.
export function ticketForSeat(sale, chosenId) {
  if (!sale) return null;
  return sale.tickets.find((ticket) => String(ticket.id) === String(chosenId)) || sale.tickets[0];
}

// What each section has open and the price to show for it: the lowest open one, or the lowest of all once it has sold out.
export function sectionOpenings(seats, { saleOf, isOpen }) {
  const bySection = new Map();
  for (const seat of seats || []) {
    if (!bySection.has(seat.sectionId)) bySection.set(seat.sectionId, { count: 0, open: [Infinity, -Infinity], all: [Infinity, -Infinity] });
    const entry = bySection.get(seat.sectionId);
    const free = isOpen(seat);
    if (free) entry.count += 1;
    const sale = saleOf(seat);
    if (!sale) continue;
    const high = sale.several ? Infinity : sale.low;
    for (const range of free ? [entry.open, entry.all] : [entry.all]) {
      range[0] = Math.min(range[0], sale.low);
      range[1] = Math.max(range[1], high);
    }
  }
  const out = new Map();
  for (const [sectionId, { count, open, all }] of bySection) {
    const [low, high] = open[0] < Infinity ? open : all;
    out.set(sectionId, { open: count, low: low < Infinity ? low : null, several: high > low });
  }
  return out;
}

// The colours of a map with price levels: each chair takes its level's, each section its most common level's, and the legend names the levels.
// Chairs outside any level keep their section's price band. With no level on any chair, everything on sale shares one colour and there's no legend.
export function buildSeatTiers({ sections = [], seats = [], seating = null, saleOf = () => null, tickets = [] } = {}) {
  const sectionTiers = seating?.sectionTiers || {};
  const used = new Map();
  const counts = new Map();
  for (const seat of seats) {
    const sale = isOnSale(seat) ? saleOf(seat) : null;
    if (!sale) continue;
    if (sale.level) used.set(sale.level.id, sale);
    if (!counts.has(seat.sectionId)) counts.set(seat.sectionId, new Map());
    const own = counts.get(seat.sectionId);
    own.set(sale, (own.get(sale) || 0) + 1);
  }
  if (!used.size) {
    const { priceBySectionId } = buildPriceTiers(sections, sectionTiers, tickets);
    const colorBySectionId = Object.fromEntries(sections.map((s) => [s.id, s.id in priceBySectionId ? OPEN : UNPRICED]));
    return { colorBySectionId, priceBySectionId, legend: [], colorOf: null };
  }

  const isPlain = (section) => section.kind === "ga" || [...(counts.get(section.id)?.keys() ?? [])].some((sale) => !sale.level);
  const levels = eventLevels(seating).filter((level) => used.has(level.id));
  const plain = buildPriceTiers(sections.filter(isPlain), sectionTiers, tickets, scaleApartFrom(levels.map((level) => level.color)));
  const bands = new Map(levels.map((level) => [level.id, { key: level.id, hex: level.color }]));

  const colorBySectionId = {};
  for (const section of sections) {
    let most = null;
    let mostCount = 0;
    for (const [sale, count] of counts.get(section.id) ?? []) {
      if (count > mostCount) [most, mostCount] = [sale, count];
    }
    colorBySectionId[section.id] = most?.level ? bands.get(most.level.id) : plain.colorBySectionId[section.id] || UNPRICED;
  }

  return {
    colorBySectionId,
    priceBySectionId: plain.priceBySectionId,
    legend: [
      ...levels.map((level) => {
        const { low, several } = used.get(level.id);
        return { ...bands.get(level.id), label: level.name, price: low, several };
      }),
      ...plain.legend,
    ],
    colorOf: (seat) => {
      const sale = saleOf(seat);
      if (!sale) return null;
      return sale.level ? sale.level.color : plain.colorBySectionId[seat.sectionId]?.hex ?? null;
    },
  };
}

// The same colours with what's gone left out: a section takes the colour most of its open chairs have, and one with nothing open has none.
// The key keeps only the prices a buyer can still get. `openZoneIds` are the standing zones with places left.
export function openColors({ seats = [], tiers, isOpen, openZoneIds = [] }) {
  const counts = new Map();
  for (const seat of seats) {
    if (!isOpen(seat)) continue;
    const band = tiers.colorBySectionId[seat.sectionId];
    const hex = tiers.colorOf?.(seat) ?? band?.hex;
    if (!hex) continue;
    if (!counts.has(seat.sectionId)) counts.set(seat.sectionId, new Map());
    const own = counts.get(seat.sectionId);
    own.set(hex, (own.get(hex) || 0) + 1);
  }

  const colorBySectionId = {};
  const left = new Set();
  for (const [sectionId, own] of counts) {
    const [[hex]] = [...own].sort((a, b) => b[1] - a[1]);
    colorBySectionId[sectionId] = { hex };
    for (const color of own.keys()) left.add(color);
  }
  for (const id of openZoneIds) {
    const hex = tiers.colorBySectionId[id]?.hex;
    if (!hex) continue;
    colorBySectionId[id] = { hex };
    left.add(hex);
  }
  return { colorBySectionId, legend: tiers.legend.filter((band) => left.has(band.hex)) };
}

// The tickets each section opens, told from its paint alone: a plan drawn without its chairs can't say which of them each row covers.
export function ticketsBySection({ sections = [], seating = null, paint = [] } = {}) {
  const levelById = new Map(eventLevels(seating).map((level) => [level.id, level]));
  const whole = new Map();
  const parts = new Map();
  for (const mark of paint || []) {
    const level = levelById.get(String(mark?.levelId));
    if (!level) continue;
    if (!mark.seatId && mark.rowLabel == null) whole.set(mark.sectionId, level);
    else if (parts.has(mark.sectionId)) parts.get(mark.sectionId).add(level);
    else parts.set(mark.sectionId, new Set([level]));
  }
  const out = new Map();
  for (const section of sections) {
    const plain = seating?.sectionTiers?.[section.id];
    const base = plain == null || plain === "" ? [] : [String(plain)];
    if (section.kind === "ga") {
      out.set(section.id, base);
      continue;
    }
    const painted = [...(parts.get(section.id) || [])].flatMap((level) => level.ticketIds);
    out.set(section.id, [...new Set([...(whole.get(section.id)?.ticketIds ?? base), ...painted])]);
  }
  return out;
}

export default buildPriceTiers;
