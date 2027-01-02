// A ticket type's sales window and order limits, read from the `rules` its tickets carry. Pure, shared by the page and the server.

import { dateToWall, fmtTime, safeZone } from "../meetings/time.js";
import { eventMoment } from "./event_moment.js";

const HOUR = 3_600_000;

export function ticketWindow(rules, timezone) {
  const zone = safeZone(timezone);
  const sales = rules?.sales?.mode === "window" ? rules.sales : {};
  const starts = [eventMoment(sales.startAt, zone), rules?.visibility === "scheduled" ? eventMoment(rules?.onSaleAt, zone) : null].filter(Boolean);
  return {
    opensAt: starts.length ? new Date(Math.max(...starts.map((d) => d.getTime()))) : null,
    closesAt: eventMoment(sales.endAt, zone, { endOfDay: true }),
  };
}

function day(date, timezone) {
  const wall = dateToWall(date, timezone);
  const label = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${wall.date}T00:00:00Z`));
  return `${label}, ${fmtTime(date, timezone)}`;
}

// "" while the ticket is on sale; otherwise a short label for its card ("On sale 4 Jan, 10:00 AM" / "Sales closed").
// `headStartHours` is how much earlier a member may buy.
export function ticketClosedLabel(ticket, event, now = new Date(), { headStartHours = 0 } = {}) {
  const { opensAt, closesAt } = ticketWindow(ticket?.rules, event?.timezone);
  if (opensAt && now.getTime() + headStartHours * HOUR < opensAt.getTime()) return `On sale ${day(opensAt, safeZone(event?.timezone))}`;
  if (closesAt && now >= closesAt) return "Sales closed";
  return "";
}

const positive = (value) => Math.max(0, Math.floor(Number(value) || 0));

export const ticketMinimum = (ticket) => Math.max(1, positive(ticket?.rules?.minPerOrder));
// Infinity when the ticket type sets no maximum.
export const ticketMaximum = (ticket) => positive(ticket?.rules?.maxPerOrder) || Infinity;

// Why these lines [{ ticketId, name, qty }] can't be bought right now, or "". `limits: false` skips the per-order numbers, as inside a bundle.
export function ticketRulesProblem(event, lines, now = new Date(), { headStartHours = 0, limits = true } = {}) {
  const tickets = new Map((Array.isArray(event?.tickets) ? event.tickets : []).map((t) => [String(t.id), t]));
  for (const line of lines) {
    const ticket = tickets.get(String(line.ticketId));
    if (!ticket?.rules) continue;
    const name = line.name || ticket.name || "This ticket";
    const closed = ticketClosedLabel(ticket, event, now, { headStartHours });
    if (closed) return closed === "Sales closed" ? `Sales for ${name} have closed.` : `${name} isn't on sale yet. ${closed}.`;
    if (!limits) continue;
    const min = ticketMinimum(ticket);
    const max = ticketMaximum(ticket);
    if (line.qty < min) return `Please buy at least ${min} ${name} tickets per order.`;
    if (line.qty > max) return `You can buy up to ${max} ${name} ${max === 1 ? "ticket" : "tickets"} per order.`;
  }
  return "";
}
