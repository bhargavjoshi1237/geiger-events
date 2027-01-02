import { fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { isGatedTicket } from "../events/access_codes.js";
import { requiresApproval } from "../events/approval.js";
import { eventCurrency } from "../events/currencies.js";
import { eventStartsAt } from "../events/event_moment.js";
import { buildQuote, bookingQuote, orderRecord, storedQuote } from "../events/quote.js";
import { salesClosed } from "../events/sale_checks.js";
import { slotBookingRequired } from "../events/slots.js";
import { linesFromSeats, linesName } from "../orders/lines.js";
import { seatPricing } from "../seating/levels.js";

// Season tickets: the same seats at every event of a set, for each event's own price less a percentage. Pure.

export const SEASON_STATUSES = ["Draft", "On sale", "Closed"];
export const EMPTY_SEASON = { name: "Season ticket", description: "", eventIds: [], percent: 10, maxSeats: 8, status: "Draft", opensAt: null, closesAt: null };
// A season of one is a normal ticket.
export const FEWEST_EVENTS = 2;

const mapOf = (event) => event?.seating?.seatMapId || "";

// Why an event can't be part of a season ticket right now, or "". `like` is the event the others have to match.
export function seasonEventProblem(event, like = null, now = new Date()) {
  const starts = eventStartsAt(event);
  if (event.status === "Cancelled") return "This event is cancelled.";
  if (starts && starts <= now) return "This event has started.";
  const closed = salesClosed(event);
  if (closed) return closed;
  if (event.visibility === "Private") return "This event is private.";
  if (!mapOf(event)) return "This event has no seat map.";
  if (requiresApproval(event)) return "This event approves each guest first.";
  if (slotBookingRequired(event)) return "This event sells time slots.";
  if (like && mapOf(event) !== mapOf(like)) return "This event uses a different seat map.";
  if (like && eventCurrency(event) !== eventCurrency(like)) return "This event sells in another currency.";
  return "";
}

const byDate = (a, b) => (eventStartsAt(a)?.getTime() ?? Infinity) - (eventStartsAt(b)?.getTime() ?? Infinity) || String(a.id).localeCompare(String(b.id));

// { covered, left: [{ event, reason }] }: events that have passed drop out by themselves, so a season sold late costs less.
export function splitSeason(events, now = new Date()) {
  const sorted = [...events].sort(byDate);
  const like = sorted.find((event) => !seasonEventProblem(event, null, now)) || null;
  const covered = [];
  const left = [];
  for (const event of sorted) {
    const reason = seasonEventProblem(event, like, now);
    if (reason) left.push({ event, reason });
    else covered.push(event);
  }
  return { covered, left };
}

// Why nobody can buy this season ticket right now, or "".
export function seasonClosed(season, covered, now = new Date()) {
  if (season.status === "Draft") return "This season ticket isn't on sale yet.";
  if (season.status === "Closed") return "This season ticket is no longer on sale.";
  if (season.opensAt && new Date(season.opensAt) > now) return "This season ticket isn't on sale yet.";
  if (season.closesAt && new Date(season.closesAt) <= now) return "This season ticket is no longer on sale.";
  if (covered.length < FEWEST_EVENTS) return "There aren't enough upcoming events left in this season.";
  return "";
}

const less = (price, percent, currency) => Math.round((toMinorUnits(Number(price) || 0, currency) * (100 - percent)) / 100);

// What a chair is sold as at each event. `paint` maps an event id to that event's price level marks.
export function seasonSales(covered, paint = {}) {
  return covered.map((event) => {
    const tickets = (event.tickets || []).filter((t) => t?.id != null && !isGatedTicket(event, t.id));
    const byId = new Map(tickets.map((t) => [String(t.id), t]));
    const { ticketIdsOf } = seatPricing({ seating: event.seating, paint: paint[event.id] || [], tickets });
    return { event, tickets, ticketOf: (seat) => byId.get(ticketIdsOf(seat)[0]) || null };
  });
}

// The chair's ticket at every event, or null when one of them doesn't sell it.
function ticketsOf(seat, sales) {
  const tickets = sales.map((sale) => sale.ticketOf(seat));
  return tickets.every(Boolean) ? tickets : null;
}

const NOT_SOLD = "none";

// The season as one event the seat picker can show: a ticket for each mix of prices, and where on the map each applies.
// `rowOf` gives the row of the chairs that are priced one by one: a map from seat id to { sectionId, rowLabel }. `standing` are the areas without chairs, which aren't sold.
export function seasonMap({ covered, paint = {}, percent, rowOf = new Map(), maxSeats = 8, standing = new Set() }) {
  const sales = seasonSales(covered, paint);
  const currency = eventCurrency(covered[0]);
  const tickets = new Map();
  const keyOf = (seat) => {
    const found = ticketsOf(seat, sales);
    if (!found) return NOT_SOLD;
    const mix = found.map((t) => String(t.id)).join("|");
    if (!tickets.has(mix)) {
      const total = found.reduce((sum, t) => sum + less(t.price, percent, currency), 0);
      tickets.set(mix, { id: `season-${tickets.size + 1}`, name: found[0].name || "Ticket", price: fromMinorUnits(total, currency), rules: { maxPerOrder: maxSeats } });
    }
    return tickets.get(mix).id;
  };

  const marks = covered.flatMap((event) => paint[event.id] || []).filter((m) => !standing.has(m.sectionId));
  const sectionIds = new Set([...covered.flatMap((event) => Object.keys(event.seating?.sectionTiers || {})), ...marks.map((m) => m.sectionId)].filter((sectionId) => !standing.has(sectionId)));
  const sectionKey = new Map([...sectionIds].map((sectionId) => [sectionId, keyOf({ sectionId })]));

  const own = [];
  const rowKey = new Map();
  for (const { sectionId, rowLabel, seatId } of marks) {
    if (seatId || rowLabel == null || rowKey.has(`${sectionId}::${rowLabel}`)) continue;
    const key = keyOf({ sectionId, rowLabel });
    rowKey.set(`${sectionId}::${rowLabel}`, key);
    if (key !== sectionKey.get(sectionId)) own.push({ sectionId, rowLabel, seatId: null, levelId: key });
  }
  for (const seatId of new Set(marks.map((m) => m.seatId).filter(Boolean))) {
    const at = rowOf.get(seatId);
    if (!at) continue;
    const key = keyOf({ seatId, ...at });
    if (key !== (rowKey.get(`${at.sectionId}::${at.rowLabel}`) ?? sectionKey.get(at.sectionId))) own.push({ ...at, seatId, levelId: key });
  }

  const list = [...tickets.values()];
  return {
    tickets: list,
    paint: own,
    seating: {
      seatMapId: mapOf(covered[0]),
      seatView: covered[0].seating.seatView,
      mode: "map-first",
      holdMinutes: Math.max(10, Number(covered[0].seating?.holdMinutes) || 10),
      noSingles: covered.some((event) => event.seating?.noSingles === true),
      sectionTiers: Object.fromEntries([...sectionKey].filter(([, key]) => key !== NOT_SOLD)),
      levels: own.length ? [...list.map((t) => ({ id: t.id, name: t.name, ticketIds: [t.id] })), { id: NOT_SOLD, name: "Not on sale", ticketIds: [] }] : [],
    },
  };
}

// The whole purchase priced: one part per event, each with its own tax, sorted as book_season_order books them.
// `seats` is [{ seatId, sectionId, rowLabel }]. Null when an event doesn't sell one of the seats.
export function priceSeason({ season, covered, paint = {}, seats }) {
  const currency = eventCurrency(covered[0]);
  const sales = seasonSales(covered, paint);
  const parts = [];
  let listed = 0;
  for (const { event, tickets, ticketOf } of sales) {
    const chosen = {};
    for (const seat of seats) {
      const ticket = ticketOf(seat);
      if (!ticket) return null;
      chosen[seat.seatId] = String(ticket.id);
      listed += toMinorUnits(Number(ticket.price) || 0, currency);
    }
    const lowered = tickets.map((t) => ({ ...t, price: fromMinorUnits(less(t.price, season.percent, currency), currency) }));
    const lines = linesFromSeats(Object.keys(chosen), chosen, lowered);
    const subtotal = lines.reduce((sum, line) => sum + toMinorUnits(line.price, currency) * line.qty, 0);
    // Only the event's tax applies here: its codes, early bird and order size prices are for single tickets.
    const quote = buildQuote({ tax: event.tax }, { currency, ticketSubtotal: fromMinorUnits(subtotal, currency), qty: seats.length });
    const unit = lines.length > 1 ? Math.round((fromMinorUnits(subtotal, currency) / seats.length) * 100) / 100 : lines[0].price;
    const mixed = lines.length > 1 ? lines.map((line) => ({ ...line, unit: line.price })) : null;
    const record = orderRecord(quote, { event, qty: seats.length, unit, lines: mixed });
    parts.push({
      eventId: event.id,
      ticket: linesName(lines),
      ticketId: mixed ? null : lines[0].ticketId,
      price: unit,
      lines: mixed,
      quote: bookingQuote(storedQuote(quote, { unit, record })),
      season: { name: season.name, percent: season.percent },
      tickets: quote.tickets,
      tax: quote.tax.added,
      total: quote.total,
    });
  }
  const sum = (key) => parts.reduce((n, part) => n + part[key], 0);
  return { currency, parts: parts.sort((a, b) => (a.eventId < b.eventId ? -1 : 1)), tickets: sum("tickets"), tax: sum("tax"), total: sum("total"), saved: listed - sum("tickets") };
}
