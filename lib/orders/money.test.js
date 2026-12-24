import test from "node:test";
import assert from "node:assert/strict";

import { refundTax, moneyText, moneyTotals, stripeFee } from "./money.js";

test("amounts read in their own currency", () => {
  assert.deepEqual([moneyText(20), moneyText(2015.3, "gbp"), moneyText(-5, "usd"), moneyText(1200, "jpy"), moneyText(4, "??")], ["$20", "£2,015.30", "-$5", "¥1,200", "$4"]);
});

test("different currencies are never added up", () => {
  const rows = [{ currency: "usd", total: 10 }, { currency: "eur", total: 5.5 }, { currency: "usd", total: 0.25 }];
  assert.equal(moneyTotals(rows, (r) => r.total), "$10.25 + €5.50");
  assert.equal(moneyTotals([], (r) => r.total), "$0");
});

test("the fee is Stripe's own figure or nothing", () => {
  const order = (balance, currency = "usd") => ({ currency, stripePaymentDetails: { checkoutSession: { payment_intent: { latest_charge: { balance_transaction: balance } } } } });
  assert.equal(stripeFee(order({ fee: 175, currency: "usd" })), 1.75);
  assert.equal(stripeFee(order({ fee: 175, currency: "gbp" })), null);
  assert.equal(stripeFee(order("txn_1")), null);
});

test("part refunds return the order's tax exactly, whatever the currency", () => {
  for (const [currency, total, tax, parts] of [["usd", 107, 7, [33.33, 33.33, 40.34]], ["jpy", 1100, 100, [333, 333, 434]]]) {
    let refundedTotal = 0;
    let back = 0;
    for (const amount of parts) {
      back += refundTax({ currency, total, refundedTotal, tax: { amount: tax } }, amount);
      refundedTotal += amount;
    }
    assert.equal(Math.round(back * 100) / 100, tax);
  }
  assert.equal(refundTax({ currency: "usd", total: 50, refundedTotal: 0, tax: null }, 50), 0);
});
