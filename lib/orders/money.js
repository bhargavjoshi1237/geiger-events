import { currencyExponent, fromMinorUnits, toMinorUnits } from "@geiger/pay";

import { taxInRefund } from "../events/tax.js";

// Amounts in the main unit as text, for the dashboard. Whole amounts stay whole; anything else gets every digit of its currency. Pure.
export function moneyText(amount, code = "usd") {
  const value = Number(amount) || 0;
  const currency = /^[a-z]{3}$/i.test(code || "") ? code.toLowerCase() : "usd";
  const digits = Number.isInteger(value) ? 0 : currencyExponent(currency);
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase(), minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

// A total over rows that may be in several currencies: "$120 + €45". Rows carry `currency`; different currencies are never added together.
export function moneyTotals(rows, pick, fallback = "usd") {
  const sums = new Map();
  for (const row of rows) {
    const code = String(row.currency || fallback).toLowerCase();
    sums.set(code, (sums.get(code) || 0) + (Number(pick(row)) || 0));
  }
  const parts = [...sums].filter(([, sum]) => Math.abs(sum) >= 0.005).map(([code, sum]) => moneyText(Math.round(sum * 1000) / 1000, code));
  return parts.length ? parts.join(" + ") : moneyText(0, [...sums.keys()][0] || fallback);
}

// What Stripe kept from an order's payment, from Stripe's own record. Null when it isn't known, or is in another currency than the order.
export function stripeFee(order) {
  const balance = order?.stripePaymentDetails?.checkoutSession?.payment_intent?.latest_charge?.balance_transaction;
  if (!balance || typeof balance !== "object" || typeof balance.fee !== "number") return null;
  const code = String(balance.currency || "").toLowerCase();
  return code === String(order.currency || "usd").toLowerCase() ? balance.fee / 10 ** currencyExponent(code) : null;
}

// The tax inside a refund of `amount`, so it can be reported back. Refunds that add up to the order return exactly the tax it charged.
export function refundTax(order, amount) {
  const minor = (n) => toMinorUnits(Number(n) || 0, order.currency);
  const tax = taxInRefund({ tax: minor(order.tax?.amount), total: minor(order.total), refundedBefore: minor(order.refundedTotal), amount: minor(amount) });
  return fromMinorUnits(tax, order.currency);
}
