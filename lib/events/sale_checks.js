// Checks the server makes before a buyer is charged; buy_ticket repeats the stock ones under a lock.

import { eventBundles } from "./bundles.js";
import { buyablePackage } from "./packages.js";
import { reservedTotal, ticketAvailable } from "./reserved.js";

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;

// What the buyer owes. Discounts never eat into a donation.
export function orderTotal({ unitPrice, addonUnit = 0, qty, discount = 0, group = 0, donation = 0 }) {
  const subtotal = cents((unitPrice + addonUnit) * qty);
  const off = Math.min(subtotal, cents(discount + group));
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

// True when the event, the ticket and every ticket inside a bundle still have room for this order.
export function hasStock(event, { ticketId = null, bundleId = null, qty }) {
  const bundle = bundleId ? eventBundles(event).find((b) => String(b.id) === String(bundleId)) : null;
  const lines = bundle
    ? bundle.items.map((item) => ({ ticketId: item.ticketId, qty: item.qty * qty }))
    : [{ ticketId, qty }];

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
