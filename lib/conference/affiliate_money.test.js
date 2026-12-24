import assert from "node:assert/strict";
import test from "node:test";

import { balanceOf, commissionAfterRefund, payableLines, sumText } from "./affiliate_money.js";

const row = (affiliate_id, currency, rest) => balanceOf({ affiliate_id, currency, orders: "2", pending: "0", approved: "0", paid: "0", taken_back: "0", owed_back: "0", payable: "0", ...rest });

test("two currencies are never added together", () => {
  const rows = [row("a", "usd", { approved: "12.50", payable: "12.50" }), row("a", "EUR", { approved: "8", payable: "8" }), row("b", "usd", { approved: "7.50", payable: "7.50" })];
  assert.equal(sumText(rows, (b) => b.approved), "€8 + $20");
  assert.deepEqual(payableLines(rows).map((b) => [b.affiliateId, b.currency, b.payable]), [["a", "eur", 8], ["a", "usd", 12.5], ["b", "usd", 7.5]]);
});

test("nothing is payable while refunds owe more than what's approved", () => {
  const rows = [row("a", "usd", { approved: "5", owed_back: "9", payable: "-4" }), row("a", "eur", { approved: "3", payable: "3" })];
  assert.deepEqual(payableLines(rows).map((b) => b.currency), ["eur"]);
});

test("a refund takes back the same share of the commission", () => {
  assert.equal(commissionAfterRefund({ gross: 10, total: 100, refunded: 25 }), 7.5);
  assert.equal(commissionAfterRefund({ gross: 10, total: 100, refunded: 100 }), 0);
  assert.equal(commissionAfterRefund({ gross: 10, total: 100, refunded: 120 }), 0);
  assert.equal(commissionAfterRefund({ gross: 10, total: 100, refunded: 0, closed: true }), 0);
  assert.equal(commissionAfterRefund({ gross: 500, total: 3000, refunded: 1000, decimals: 0 }), 333);
  assert.equal(commissionAfterRefund({ gross: 4, total: 0 }), 4);
});

test("no sales reads as zero", () => assert.equal(sumText([], (b) => b.paid), "$0"));
