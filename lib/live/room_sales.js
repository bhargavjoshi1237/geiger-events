import { formatMoney, fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { computeTax } from "../events/tax.js";

// Prices and rights of rooms and films sold on their own. Pure: no database, no clock of its own.

const HOUR = 3_600_000;

// The purchase that opens an item right now, or null. Something bought for good beats a rental, and a longer rental beats a shorter one.
export function activePurchase(purchases, recordId, now = Date.now()) {
  const held = purchases.filter((p) => p.record_id === recordId && p.status === "paid" && (p.kind === "buy" || Date.parse(p.expires_at) > now));
  return held.find((p) => p.kind === "buy") || held.sort((a, b) => Date.parse(b.expires_at) - Date.parse(a.expires_at))[0] || null;
}

// What a buyer pays, in the currency's smallest unit. `terms` = { currency, tax } from the event; its rates for tickets apply.
export function priceOf(amount, { currency, tax }) {
  const price = toMinorUnits(amount, currency);
  const taxed = computeTax(tax, { tickets: price });
  return { price, total: price + taxed.added, tax: taxed.amount, lines: taxed.added ? taxed.lines : [] };
}

// A sale as the guest sees it: { buy, rent }, each { amount, price, tax } or null.
export function saleView(sale, terms) {
  const offer = (amount) => {
    if (!amount) return null;
    const p = priceOf(amount, terms);
    return { amount: p.total, price: formatMoney(p.total, terms.currency, "en-US"), tax: p.tax ? formatMoney(p.tax, terms.currency, "en-US") : "" };
  };
  const rent = offer(sale.rent);
  return { buy: offer(sale.buy), rent: rent && { ...rent, days: sale.days } };
}

export const daysText = (days) => `${days} ${Number(days) === 1 ? "day" : "days"}`;

// "4 January, 14:30" in the reader's own time zone, or in `timeZone`.
export function untilText(iso, timeZone) {
  const at = new Date(iso || NaN);
  if (Number.isNaN(at.getTime())) return "";
  const options = { day: "numeric", month: "long", ...(Math.abs(at - Date.now()) > 300 * 24 * HOUR ? { year: "numeric" } : {}), hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(timeZone ? { timeZone, timeZoneName: "short" } : {}) };
  return new Intl.DateTimeFormat("en-GB", options).format(at);
}

const STATUS = { refunded: "Refunded", returned: "Sent back" };

// One purchase as the team sees it.
export function purchaseState(purchase, now = Date.now()) {
  if (purchase.status !== "paid") return STATUS[purchase.status] || "Not paid";
  if (purchase.kind === "rent" && Date.parse(purchase.expires_at) <= now) return "Rental over";
  return purchase.refunded_minor > 0 ? "Partly refunded" : "Open";
}

// What the organizer keeps of a purchase, in whole currency units.
export const keptOf = (p) => (p.status === "paid" ? fromMinorUnits(Number(p.amount_minor) - Number(p.refunded_minor), p.currency) : 0);
