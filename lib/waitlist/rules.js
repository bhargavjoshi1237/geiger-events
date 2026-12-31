import { buildTickets } from "@/components/internal/screens/events/public_page/tickets";
import { isGatedTicket } from "@/lib/events/access_codes";
import { requiresApproval } from "@/lib/events/approval";
import { orderLimitMessage } from "@/lib/events/group";
import { hasStock, orderLimit, releaseProblem } from "@/lib/events/sale_checks";
import { eventStartDate } from "@/lib/events/schedule";
import { slotBookingRequired } from "@/lib/events/slots";
import { soldOnMap } from "@/lib/seating/zones";

// What the waiting list allows. Pure, so the page, the server and the organiser's screen agree.

export const MAX_HOLD_DAYS = 7;
const DAY_MS = 86_400_000;
// A hold is let go an hour before the provider would, so nobody is promised a card that has just expired.
const SAFETY_MS = 3_600_000;
const EMAIL = /^\S+@\S+\.\S+$/;

const whole = (value, fallback, min, max) => {
  const n = Math.round(Number(value ?? fallback));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function waitlistRules(event) {
  const rules = event?.waitlistRules || {};
  return {
    autoPromote: rules.autoPromote === true,
    claimWindowHours: whole(rules.claimWindowHours, 24, 1, 336),
    notify: rules.notify !== false,
    cardHolds: rules.cardHolds === true,
    holdFirst: whole(rules.holdFirst, 10, 1, 100_000),
    holdDays: whole(rules.holdDays, 3, 1, MAX_HOLD_DAYS),
  };
}

export function waitlistOpen(event) {
  return (
    Boolean(event) &&
    event.rsvp?.waitlist !== false &&
    event.status !== "Draft" &&
    event.status !== "Ended" &&
    !requiresApproval(event) &&
    !slotBookingRequired(event)
  );
}

// Whether this many could be sold at this moment; the database checks again under a lock.
export function hasRoom(event, ticketId, qty) {
  return hasStock(event, { ticketId: ticketId || null, qty }) && !releaseProblem(event, [{ ticketId, name: "", qty }]);
}

// Tickets for a numbered seat or a booth can't be waited for, as nobody knows which one will come free.
const canWaitFor = (event, ticket) =>
  ticket?.id != null &&
  !isGatedTicket(event, ticket.id) &&
  !soldOnMap(event, ticket) &&
  !Object.values(event.expo?.boothTiers || {}).some((id) => String(id) === String(ticket.id));

// An event without ticket types has its free sign-up instead, whose id is empty.
const eventTickets = (event) => {
  if (Array.isArray(event?.tickets) && event.tickets.length) return event.tickets;
  return event ? buildTickets(event).map((ticket) => ({ ...ticket, id: "" })) : [];
};
export const ticketOf = (event, ticketId) => eventTickets(event).find((t) => String(t.id) === String(ticketId)) || null;

// The sold-out tickets a guest can wait for.
export function waitlistTickets(event) {
  if (!waitlistOpen(event)) return [];
  return eventTickets(event)
    .filter((t) => canWaitFor(event, t) && (event.status === "Sold out" || !hasRoom(event, t.id, 1)))
    .map((t) => ({ id: String(t.id), name: t.name || "Ticket", price: Number(t.price) || 0, limit: orderLimit(event, [t.id]) }));
}

// Why this guest can't join, or "".
export function joinProblem(event, { name, email, ticketId, quantity }) {
  if (!String(name || "").trim()) return "Enter your name.";
  if (!EMAIL.test(String(email || "").trim())) return "Enter a valid email address.";
  const ticket = waitlistTickets(event).find((t) => t.id === String(ticketId));
  if (!ticket) {
    const known = ticketOf(event, ticketId);
    return waitlistOpen(event) && known && canWaitFor(event, known)
      ? "There are still tickets left, so you can buy one now. Please refresh the page."
      : "There's no waitlist for this ticket.";
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > ticket.limit) return orderLimitMessage(ticket.limit);
  return "";
}

// Whether this guest may put a card on hold: in the organiser's range, for a ticket that costs money.
export function mayHold(event, entry) {
  const rules = waitlistRules(event);
  return (
    rules.cardHolds && waitlistOpen(event) && entry?.state === "waiting" && entry.place <= rules.holdFirst &&
    Number(ticketOf(event, entry.ticket_id)?.price) > 0
  );
}

// When a hold made now is let go, or null when there's no time left for one.
export function holdEnds(event, { now = new Date(), providerDays = MAX_HOLD_DAYS, heldUntil = null } = {}) {
  const ends = [now.getTime() + waitlistRules(event).holdDays * DAY_MS, now.getTime() + providerDays * DAY_MS - SAFETY_MS];
  if (heldUntil) ends.push(new Date(heldUntil).getTime() - SAFETY_MS);
  const start = eventStartDate(event);
  if (start) ends.push(start.getTime());
  const end = Math.min(...ends);
  return end > now.getTime() ? new Date(end) : null;
}

// The price to book at, so the order adds up to what the guest agreed to. buy_ticket takes an early-bird discount off itself.
export function bookingPrice(entry, pricing) {
  const agreed = Number(entry.unit_price) || 0;
  return pricing && Math.abs(Number(pricing.unitPrice) - agreed) < 0.005 ? Number(pricing.price) || 0 : agreed;
}
