import { seatPricing } from "../../../../../lib/seating/levels.js";
import { isOnSale } from "../../../../../lib/seating/seat_rules.js";
import { isStanding } from "../../../../../lib/seating/zones.js";

// Which ticket each section sells, told ticket by ticket. Saved as `seating.sectionTiers`: { [sectionId]: ticketId }.

const same = (a, b) => a != null && b != null && String(a) === String(b);
const byName = (a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), undefined, { numeric: true });

// { rows: [{ ticket, sections, chairs, standing, inLevel }], unused: [ticket], unsold: [section], ticketOf, placesOf }.
// `unsold` is what buyers can't buy at all: no ticket, and seats that no price level covers.
export function sectionTickets({ sections = [], seats = [], paint = [], seating = {}, tickets = [] }) {
  const { levelOf } = seatPricing({ seating, paint, tickets });
  const places = new Map(
    sections.map((s) => [s.id, { chairs: 0, inLevel: 0, standing: isStanding(s) ? Math.max(0, Number(s.capacity) || 0) : 0 }]),
  );
  for (const seat of seats) {
    const own = places.get(seat.sectionId);
    if (!own || !isOnSale(seat)) continue;
    own.chairs += 1;
    if (levelOf(seat)) own.inLevel += 1;
  }

  const placesOf = (section) => places.get(section.id);
  const ticketOf = (section) => tickets.find((t) => same(t.id, seating?.sectionTiers?.[section.id])) || null;
  const ordered = [...sections].sort(byName);
  const sum = (list, key) => list.reduce((n, section) => n + placesOf(section)[key], 0);

  const rows = [];
  const unused = [];
  for (const ticket of tickets) {
    const own = ordered.filter((section) => ticketOf(section) === ticket);
    if (own.length) rows.push({ ticket, sections: own, chairs: sum(own, "chairs"), standing: sum(own, "standing"), inLevel: sum(own, "inLevel") });
    else unused.push(ticket);
  }
  const unsold = ordered.filter((section) => {
    const { chairs, standing, inLevel } = placesOf(section);
    return !ticketOf(section) && chairs + standing > inLevel;
  });
  return { sections: ordered, rows, unused, unsold, ticketOf, placesOf };
}

// The map's new sectionTiers once `ticket` covers exactly the chosen sections. Entries for other maps' sections stay.
export function assignSections({ sectionTiers = {}, sections = [], ticket, chosen }) {
  const next = { ...sectionTiers };
  for (const { id } of sections) {
    if (chosen.has(id)) next[id] = ticket.id;
    else if (same(next[id], ticket.id)) delete next[id];
  }
  return next;
}

// "101 to 108, 112, Balcony": three or more numbered neighbours are written as one run.
export function sectionNames(sections) {
  const runs = [];
  for (const { name } of [...sections].sort(byName)) {
    const label = name || "Section";
    const [, prefix, digits] = /^(.*?)(\d+)$/.exec(label) || [];
    const run = runs.at(-1);
    if (digits && run?.prefix === prefix && Number(digits) === run.last + 1) {
      run.labels.push(label);
      run.last = Number(digits);
    } else runs.push({ prefix, last: Number(digits), labels: [label] });
  }
  return runs.map(({ labels }) => (labels.length > 2 ? `${labels[0]} to ${labels.at(-1)}` : labels.join(", "))).join(", ");
}

// "2,400 seats and 300 standing".
export function placesText({ chairs = 0, standing = 0 }) {
  const parts = [];
  if (chairs || !standing) parts.push(`${chairs.toLocaleString("en-US")} ${chairs === 1 ? "seat" : "seats"}`);
  if (standing) parts.push(`${standing.toLocaleString("en-US")} standing`);
  return parts.join(" and ");
}
