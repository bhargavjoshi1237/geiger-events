import assert from "node:assert/strict";
import test from "node:test";

import { balanceOf, commissionAfterRefund, payableLines, programPhase, sumText, ticketRates, typeRate, withTypeRate } from "./affiliate_money.js";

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

test("a ticket's rate survives a rename, and one saved under its name still counts", () => {
  const vip = { id: "t1", name: "VIP" };
  assert.equal(typeRate({ t1: 20 }, { id: "t1", name: "Gold" }), 20);
  assert.equal(typeRate({ VIP: 15 }, vip), 15);
  assert.equal(typeRate({ t1: 0 }, vip), 0);
  assert.equal(typeRate({ t2: 5 }, vip), null);
  assert.equal(typeRate(null, vip), null);
  assert.deepEqual(withTypeRate({ VIP: 15, t2: 5 }, vip, 20), { t2: 5, t1: 20 });
  assert.deepEqual(withTypeRate({ VIP: 15, t1: 20, t2: 5 }, vip, null), { t2: 5 });
});

test("an affiliate sees only the tickets that pay differently", () => {
  const tickets = [{ id: "t1", name: "VIP" }, { id: "t2", name: "Standard" }, { id: "t3", name: "Student" }];
  assert.deepEqual(ticketRates(tickets, { t1: 20 }, ["Student"]), [{ name: "VIP", rate: 20 }, { name: "Student", rate: null }]);
  assert.deepEqual(ticketRates(undefined, { t1: 20 }, null), []);
});

test("a program earns from its start up to its end", () => {
  const dates = { startsAt: "2026-06-01T09:00:00Z", endsAt: "2026-06-10T09:00:00Z" };
  assert.equal(programPhase(dates, Date.parse("2026-06-01T08:59:00Z")), "waiting");
  assert.equal(programPhase(dates, Date.parse("2026-06-01T09:00:00Z")), "");
  assert.equal(programPhase(dates, Date.parse("2026-06-10T09:00:00Z")), "over");
  assert.equal(programPhase({}, Date.now()), "");
});

test("no sales reads as zero", () => assert.equal(sumText([], (b) => b.paid), "$0"));
