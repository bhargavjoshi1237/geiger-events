import { ticketMaximum, ticketMinimum } from "./ticket_rules.js";

export const EMPTY_GROUP = {
  minSeats: 5,
  maxSeats: 0, // 0 = no max
  discountPercent: 10,
  requireApproval: false,
  eligibleTickets: "all",
};

export function normalizeGroup(cfg) {
  const c = { ...EMPTY_GROUP, ...(cfg || {}) };
  return {
    ...c,
    minSeats: Math.max(1, Number(c.minSeats) || 1),
    maxSeats: Math.max(0, Number(c.maxSeats) || 0),
    discountPercent: Math.max(0, Number(c.discountPercent) || 0),
    requireApproval: !!c.requireApproval,
    eligibleTickets:
      c.eligibleTickets === "all" || !Array.isArray(c.eligibleTickets)
        ? "all"
        : c.eligibleTickets.map(String),
  };
}

export function groupPurchaseEnabled(event) {
  return !!event?.ticketRules?.groupPurchase;
}

export function groupConfig(event) {
  return normalizeGroup(event?.groupPurchase);
}

export function groupAllowsTicket(event, ticketId) {
  const c = groupConfig(event);
  if (c.eligibleTickets === "all") return true;
  return ticketId != null && c.eligibleTickets.includes(String(ticketId));
}

export function isGroupQty(event, ticketId, qty) {
  if (!groupPurchaseEnabled(event) || !groupAllowsTicket(event, ticketId)) return false;
  const c = groupConfig(event);
  const q = Number(qty) || 0;
  if (q < c.minSeats) return false;
  if (c.maxSeats > 0 && q > c.maxSeats) return false;
  return true;
}

const PLAIN_ORDER = 10;
const LARGEST_ORDER = 50;

// Most tickets one order may hold: the ticket type's own maximum when it sets one, else ten. Group sales raise it to the organiser's maximum.
export function maxOrderQty(event, ticketId) {
  const ticket = (Array.isArray(event?.tickets) ? event.tickets : []).find((t) => ticketId != null && String(t.id) === String(ticketId));
  const own = Math.min(ticketMaximum(ticket), LARGEST_ORDER);
  const plain = ticketMaximum(ticket) === Infinity ? Math.max(PLAIN_ORDER, ticketMinimum(ticket)) : own;
  if (!groupPurchaseEnabled(event) || !groupAllowsTicket(event, ticketId)) return plain;
  return Math.min(own, groupConfig(event).maxSeats || LARGEST_ORDER);
}

export const orderLimitMessage = (limit) =>
  `You can buy up to ${limit} ticket${limit === 1 ? "" : "s"} in one order.`;

export function groupDiscountAmount(event, ticketSubtotal) {
  const c = groupConfig(event);
  const base = Number(ticketSubtotal) || 0;
  if (base <= 0 || c.discountPercent <= 0) return 0;
  return Math.max(0, Math.round((base * c.discountPercent) / 100 * 100) / 100);
}

export function attendeesValid(attendees, qty) {
  if (!Array.isArray(attendees) || attendees.length !== Number(qty)) return false;
  return attendees.every((a) => a && typeof a.email === "string" && a.email.includes("@"));
}
