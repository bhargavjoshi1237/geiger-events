// Standing zones ("ga" sections) sell by number: a capacity, and no chairs.
// Orders record the ticket, not the zone, so zones sold under one ticket share one pool of places.

import { inAnyLevel } from "./levels.js";

const same = (a, b) => a != null && b != null && String(a) === String(b);
const count = (n) => Math.max(0, Math.floor(Number(n) || 0));

export const isStanding = (section) => section?.kind === "ga";

// Whether any section of the map is sold under this ticket.
export function ticketOnMap(sectionTiers, ticketId) {
  return Object.values(sectionTiers || {}).some((id) => same(id, ticketId));
}

// The sections one ticket opens, and how many people its standing zones hold together.
export function ticketPlaces(sections, sectionTiers, ticketId) {
  const own = (sections || []).filter((s) => same(sectionTiers?.[s.id], ticketId));
  const standing = own.filter(isStanding);
  return {
    seated: own.filter((s) => !isStanding(s)),
    standing,
    capacity: standing.reduce((sum, s) => sum + count(s.capacity), 0),
  };
}

// How many of a ticket's sales came with a chair, from its seat rows: { orderId, quantity, groupSize }.
// Counted by order: a refund frees the chair but stays in the ticket's tally, and moving a buyer adds a second row.
export function seatedSales(rows) {
  const byOrder = new Map();
  for (const row of rows || []) {
    if (row?.orderId) byOrder.set(row.orderId, Math.max(1, count(row.groupSize) || count(row.quantity)));
  }
  return [...byOrder.values()].reduce((sum, n) => sum + n, 0);
}

// Every sale without a chair is taken to be standing. Mirrors events.standing_places_left.
export function standingLeft({ capacity, sold = 0, seated = 0 }) {
  return Math.max(0, count(capacity) - Math.max(0, count(sold) - count(seated)));
}

// The places left under a ticket as a buyer's page can tell: the database's own count when the map carries it, else worked out from the public tallies.
export function publicPlacesLeft({ places, ticketId, ticketSold, seats, taken }) {
  const counted = places.standing.find((s) => s.ticketPlacesLeft != null);
  if (counted) return count(counted.ticketPlacesLeft);
  const sectionIds = new Set(places.seated.map((s) => s.id));
  const seated = (seats || []).filter((s) => sectionIds.has(s.sectionId) && taken?.has(s.id)).length;
  return standingLeft({ capacity: places.capacity, sold: ticketSold?.[ticketId], seated });
}

// Whether buying this takes the seat map: a ticket sold in one of its sections or price levels, or a bundle holding one.
export function soldOnMap(event, ticket) {
  const sectionTiers = event?.seating?.sectionTiers;
  if (!event?.seating?.seatMapId || !ticket) return false;
  const onMap = (id) => ticketOnMap(sectionTiers, id) || inAnyLevel(event.seating, id);
  if (!ticket.bundleId) return onMap(ticket.id);
  const bundle = (event.bundles || []).find((b) => same(b?.id, ticket.bundleId));
  return (bundle?.items || []).some((item) => onMap(item?.ticketId));
}

// Why an order with no seat hold can't go ahead, or "" when it can.
// `lines` is the ticket bought, or each ticket in a bundle; bundles have no way to pick seats, so only their standing places are checked.
// `levels` are the event's price levels: a ticket one of them sells is for chairs, even when no section is mapped to it.
export function seatlessProblem({ sections, sectionTiers, levels = [], lines, ticketSold, seatedByTicket, bundle = false }) {
  const wanted = new Map();
  for (const line of lines || []) {
    if (line?.ticketId == null) continue;
    const id = String(line.ticketId);
    wanted.set(id, (wanted.get(id) || 0) + count(line.qty));
  }
  for (const [ticketId, qty] of wanted) {
    const { seated, standing, capacity } = ticketPlaces(sections, sectionTiers, ticketId);
    const chairs = seated.length > 0 || inAnyLevel({ levels }, ticketId);
    if (!standing.length) {
      if (chairs && !bundle) return "Please choose your seats for this ticket.";
      continue;
    }
    const left = standingLeft({ capacity, sold: ticketSold?.[ticketId], seated: seatedByTicket?.[ticketId] });
    if (qty <= left) continue;
    if (left > 0) return `Only ${left} standing place${left === 1 ? " is" : "s are"} left for this ticket.`;
    return chairs && !bundle
      ? "The standing places for this ticket are sold out. Please choose seats on the map."
      : "The standing places for this ticket are sold out.";
  }
  return "";
}

// The zones a buyer can pick, each with the places still open; `leftOf(ticketId, places)` answers for the shared pool.
export function standingZones({ sections, sectionTiers, tickets, leftOf }) {
  const zones = [];
  for (const section of sections || []) {
    if (!isStanding(section)) continue;
    const ticket = (tickets || []).find((t) => same(t.id, sectionTiers?.[section.id]));
    if (!ticket) continue;
    const capacity = count(section.capacity);
    zones.push({
      id: section.id,
      name: section.name || "Standing",
      ticketId: ticket.id,
      ticketName: ticket.name || "",
      price: Number(ticket.price) || 0,
      capacity,
      left: Math.max(0, Math.min(capacity, leftOf(ticket.id, ticketPlaces(sections, sectionTiers, ticket.id)))),
    });
  }
  return zones;
}
