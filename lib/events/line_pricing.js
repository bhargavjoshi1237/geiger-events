import { couponAppliesToTicket, discountAmountFor, ticketDiscountIds } from "./discount_rules.js";
import { earlybirdReduction } from "./earlybird.js";

// Money for an order that mixes ticket types, shared by the storefront's preview and the server. buy_ticket records the same totals.

const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;
const sum = (list, of) => list.reduce((total, item) => total + of(item), 0);

const ticketOf = (event, line) =>
  (Array.isArray(event?.tickets) ? event.tickets : []).find((t) => String(t.id) === String(line.ticketId)) || null;

// Each line's `unit` after early bird, their exact sum, and what early bird took off in all. `price` and `unitPrice` are averages, for display only.
export function priceLines(event, lines) {
  const priced = lines.map((line) => ({ ...line, unit: cents(line.price - earlybirdReduction(event, line.price)) }));
  const qty = sum(priced, (line) => line.qty);
  const listed = sum(priced, (line) => line.price * line.qty);
  const ticketSubtotal = cents(sum(priced, (line) => line.unit * line.qty));
  return {
    lines: priced,
    qty,
    ticketSubtotal,
    earlybird: cents(listed - ticketSubtotal),
    price: cents(listed / qty),
    unitPrice: cents(ticketSubtotal / qty),
  };
}

// Every code the order's tickets accept between them.
export const lineCouponIds = (event, lines) => [...new Set(lines.flatMap((line) => ticketDiscountIds(ticketOf(event, line))))];

// What an applied code takes off, mirroring events.resolve_lines_discount: only lines whose ticket accepts it count, as one purchase.
export function linesDiscount(event, applied, { lines, addonUnit = 0 }) {
  if (!applied) return 0;
  // The page editor's stand-in code belongs to no ticket, so it counts wherever a code would.
  const accepts = (ticket) =>
    applied.id === "preview" ? ticketDiscountIds(ticket).length > 0 : couponAppliesToTicket(ticket, applied.id);
  const counted = lines.filter((line) => accepts(ticketOf(event, line)));
  if (!counted.length) return 0;
  const extra = event.discountSettings?.appliesTo === "tickets" ? 0 : Math.max(0, addonUnit);
  return discountAmountFor(applied, {
    base: cents(sum(counted, (line) => line.qty * (Math.max(0, line.unit) + extra))),
    qty: sum(counted, (line) => line.qty),
    maxDiscount: applied.maxDiscount ?? null,
  });
}
