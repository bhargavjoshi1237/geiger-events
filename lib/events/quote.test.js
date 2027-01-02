import test from "node:test";
import assert from "node:assert/strict";

import { bookingQuote, buildQuote, groupRows, major, orderRecord, storedQuote, stripeLines } from "./quote.js";
import { taxFor } from "./tax.js";

const vat = (over = {}) => ({ tax: taxFor({ enabled: true, rates: [{ id: "v", name: "VAT", percent: 20, tickets: true, addons: true }], ...over }) });
const sum = (items) => items.reduce((n, i) => n + i.amount * i.quantity, 0);

test("discounts come off before tax and never touch the donation", () => {
  const q = buildQuote(vat(), { currency: "usd", ticketSubtotal: 100, addonUnit: 5, qty: 2, codeAmount: 11, donation: 10 });
  assert.deepEqual([q.tickets, q.addons, q.off, q.tax.amount, q.donation, q.total], [10000, 1000, 1100, 1980, 1000, 12880]);
  const all = buildQuote(vat(), { currency: "usd", ticketSubtotal: 20, qty: 1, codeAmount: 500, donation: 5 });
  assert.deepEqual([all.off, all.tax.amount, all.total], [2000, 0, 500]);
});

test("what Stripe is sent adds up to the quote, in every currency", () => {
  for (const [currency, price] of [["usd", 19.99], ["jpy", 1999], ["kwd", 4.25]]) {
    const q = buildQuote(vat(), { currency, ticketSubtotal: price * 3, addonUnit: 1, qty: 3, codeAmount: 2 });
    const items = stripeLines(q, { eventName: "Gala", tickets: [{ name: "Adult", unit: price, qty: 3 }], addons: [], donationName: "Donation" });
    assert.equal(sum(items) - q.off, q.total, currency);
  }
});

test("prices that already include tax aren't raised", () => {
  const q = buildQuote(vat({ inclusive: true }), { currency: "gbp", ticketSubtotal: 120, qty: 1 });
  assert.deepEqual([q.total, q.tax.amount, q.tax.added], [12000, 2000, 0]);
  assert.ok(!stripeLines(q, { eventName: "Gala", tickets: [{ name: "Adult", unit: 120, qty: 1 }], addons: [], donationName: "" }).some((i) => /VAT/.test(i.name)));
});

test("a member's discount and free add-ons", () => {
  const member = { planId: "p", planName: "Gold", percent: 10, freeAddons: true };
  const q = buildQuote({}, { currency: "usd", ticketSubtotal: 50, addonUnit: 8, qty: 1, codeAmount: 5, member });
  assert.deepEqual([q.reductions.member, q.total], [450 + 800, 5800 - 500 - 1250]);
});

test("a quantity rule can raise or lower the order", () => {
  const rule = (config) => ({ pricingRules: [{ kind: "quantity", config: { minQty: 4, applyPer: "ticket", adjustment: "flat", value: 5, ...config } }] });
  assert.equal(buildQuote(rule({ direction: "decrease" }), { currency: "usd", ticketSubtotal: 80, qty: 4 }).total, 6000);
  assert.equal(buildQuote(rule({ direction: "increase" }), { currency: "usd", ticketSubtotal: 80, qty: 4 }).total, 10000);
  assert.equal(buildQuote(rule({ direction: "decrease" }), { currency: "usd", ticketSubtotal: 60, qty: 3 }).total, 6000);
});

test("a group's rows add up to the payment and its tax", () => {
  const q = buildQuote(vat(), { currency: "usd", ticketSubtotal: 99.99, qty: 7, donation: 3 });
  const rows = groupRows(q, 7);
  const cents = (n) => Math.round(n * 100);
  assert.equal(rows.reduce((n, r) => n + cents(r.total), 0), q.total);
  assert.equal(rows.reduce((n, r) => n + cents(r.record.tax.amount), 0), q.tax.amount);
});

test("a group paid in another currency splits that payment too", () => {
  const q = buildQuote({}, { currency: "usd", ticketSubtotal: 600, qty: 6, donation: 7 });
  const stored = storedQuote(q, { unit: 100, record: {}, charge: { currency: "eur", amount: 546.37, rate: 0.9 } });
  const { rows, record } = bookingQuote(stored, Array.from({ length: 6 }, () => ({})));
  const cents = (n) => Math.round(n * 100);
  assert.equal(record.charge.amount, 546.37);
  assert.equal(rows.reduce((n, r) => n + cents(r.record.charge.amount), 0), 54637);
  assert.ok(rows.slice(1).every((r) => Math.abs(r.record.charge.amount - 90) < 0.2 && r.record.charge.rate === 0.9));
});

test("the booking records the same numbers after a trip through Stripe's metadata", () => {
  const event = vat();
  const q = buildQuote(event, { currency: "usd", ticketSubtotal: 40, qty: 2, codeAmount: 4 });
  const record = orderRecord(q, { event, qty: 2, unit: 20, discount: { id: "c", code: "TEN" } });
  const back = JSON.parse(JSON.stringify(storedQuote(q, { unit: 20, record, charge: { currency: "eur", amount: 39.74, rate: 0.92 } })));
  const booked = bookingQuote(back, [{}, {}]);
  assert.equal(booked.total, major(q, q.total));
  assert.equal(booked.record.discount.amount, 4);
  assert.equal(booked.record.tax.amount, 7.2);
  assert.equal(booked.record.charge.currency, "eur");
  assert.equal(booked.rows.length, 2);
  assert.equal(bookingQuote(null), null);
});
