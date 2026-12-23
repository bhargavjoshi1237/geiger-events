// Checks the server makes before a buyer is charged; buy_ticket repeats the stock ones under a lock.

import { isGatedTicket, unlockedTicketIds } from "./access_codes.js";
import { eventBundles } from "./bundles.js";
import { maxOrderQty } from "./group.js";
import { buyablePackage } from "./packages.js";
import { reservedTotal, ticketAvailable } from "./reserved.js";
import { resolveTicketReleases } from "./ticket_releases.js";

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;

// What the buyer owes. `ticketSubtotal` is the exact sum of the tickets when `unitPrice` is only an average.
// Discounts never eat into a donation, except on a `mixed` order, where this has to land on the total buy_ticket records.
export function orderTotal({ unitPrice = 0, addonUnit = 0, qty, discount = 0, group = 0, donation = 0, ticketSubtotal = null, mixed = false }) {
  const subtotal = cents((ticketSubtotal ?? unitPrice * qty) + addonUnit * qty);
  const off = Math.min(mixed ? cents(subtotal + donation) : subtotal, cents(discount + group));
  return { subtotal, off, total: cents(subtotal - off + donation) };
}

// Why the organiser's own status stops sales, or "" while they're open.
export function salesClosed(event) {
  if (event?.status === "Ended") return "This event has ended.";
  if (event?.status === "Sold out") return "This event is sold out.";
  if (event?.status === "Draft") return "This event isn't on sale yet.";
  return "";
}

// The short label a closed buy button carries.
export function closedLabel(event) {
  if (event?.status === "Ended") return "This event has ended";
  return event?.status === "Draft" ? "Not on sale yet" : "Sold out";
}

// The most tickets this order may hold: the smallest limit among the tickets in it.
export const orderLimit = (event, ticketIds) => Math.min(...ticketIds.map((id) => maxOrderQty(event, id)));

// Why the buyer's access code doesn't open every ticket in the order, or "". buy_ticket takes one code per order.
export function accessProblem(event, ticketIds, accessCode) {
  const gated = ticketIds.filter((id) => id != null && isGatedTicket(event, id));
  if (!gated.length) return "";
  const unlocked = unlockedTicketIds(event, accessCode);
  if (gated.every((id) => unlocked.has(String(id)))) return "";
  return ticketIds.length > 1
    ? "One access code has to open every ticket in this order. Please buy the tickets that need a different code separately."
    : "This ticket needs an access code.";
}

// Why the waves on sale right now can't cover each line [{ ticketId, name, qty }], or "".
export function releaseProblem(event, lines, now = new Date()) {
  for (const line of lines) {
    const ticket = (Array.isArray(event.tickets) ? event.tickets : []).find((t) => String(t.id) === String(line.ticketId));
    if (!Array.isArray(ticket?.releases) || !ticket.releases.length) continue;
    const sold = Number(event.ticketSold?.[String(line.ticketId)]) || 0;
    const state = resolveTicketReleases(ticket, { sold, soldOutAtMap: event.releaseSoldOutAt || {}, now });
    if (state.unlimitedUnlocked || sold + line.qty <= state.unlockedQty) continue;
    const wave = lines.length > 1 ? `This wave of ${line.name} tickets` : "This wave";
    return state.nextRelease?.unlocksAt
      ? `${wave} is sold out — the next wave opens ${state.nextRelease.unlocksAt}.`
      : `${wave} is sold out — the next wave isn't open yet.`;
  }
  return "";
}

// True when the event, the ticket and every ticket inside a bundle or a mixed order's `lines` still have room.
export function hasStock(event, { ticketId = null, bundleId = null, qty, lines: mixed = null }) {
  const bundle = bundleId ? eventBundles(event).find((b) => String(b.id) === String(bundleId)) : null;
  const lines = bundle
    ? bundle.items.map((item) => ({ ticketId: item.ticketId, qty: item.qty * qty }))
    : mixed || [{ ticketId, qty }];

  const capacity = Number(event.capacity) || 0;
  if (capacity > 0) {
    const cap = capacity + Math.max(0, Number(event.capacityBuffer) || 0);
    const wanted = lines.reduce((sum, line) => sum + line.qty, 0);
    if ((Number(event.sold) || 0) + reservedTotal(event) + wanted > cap) return false;
  }

  const tickets = Array.isArray(event.tickets) ? event.tickets : [];
  return lines.every((line) => {
    const ticket = tickets.find((t) => String(t.id) === String(line.ticketId));
    if (ticket) return line.qty <= ticketAvailable(event, ticket, event.ticketSold || {});
    const pack = buyablePackage(event, line.ticketId);
    return !pack || pack.stock === null || (Number(event.ticketSold?.[pack.id]) || 0) + line.qty <= pack.stock;
  });
}
