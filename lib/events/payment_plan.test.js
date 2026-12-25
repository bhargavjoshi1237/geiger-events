import test from "node:test";
import assert from "node:assert/strict";

import { convertMinor, buyerCurrencies, chargedShare } from "./currencies.js";
import { dueDate, planFor } from "./payment_plan.js";
import { afterRefusal, owed, paidSoFar, spreadRefund } from "../orders/plan_rules.js";

const now = new Date("2026-01-31T10:00:00Z");
const event = (over = {}) => ({ date: "2026-12-01", time: "18:00", timezone: "UTC", paymentPlan: { enabled: true, installments: 3, depositPercent: 20, cadence: "monthly", ...over } });

test("the deposit and the parts add up to the order", () => {
  const plan = planFor(event(), 10001, now);
  assert.equal(plan.deposit, 2000);
  assert.deepEqual(plan.installments.map((p) => p.amount), [2667, 2667, 2667]);
  assert.equal(plan.deposit + plan.installments.reduce((n, p) => n + p.amount, 0), 10001);
  assert.deepEqual(plan.installments.map((p) => p.dueAt.slice(0, 10)), ["2026-02-28", "2026-03-31", "2026-04-30"]);
});

test("everything is paid before the event, or no plan is offered", () => {
  const soon = { ...event({ cadence: "weekly" }), date: "2026-02-18" };
  assert.equal(planFor(soon, 10000, now).installments.length, 2);
  assert.equal(planFor({ ...soon, date: "2026-02-05" }, 10000, now), null);
  assert.equal(planFor(event({ enabled: false }), 10000, now), null);
  assert.equal(planFor(event(), 300, now), null);
  assert.equal(dueDate(now, "biweekly", 1).toISOString().slice(0, 10), "2026-02-14");
});

test("a refused card is tried again, charged one late fee, then left to the buyer", () => {
  let row = { amount: 1000, late_fee: 0, attempts: 0 };
  const states = [];
  for (let i = 0; i < 4; i++) {
    row = { ...row, ...afterRefusal(row, { lateFee: 250, message: "declined", now }) };
    states.push([row.status, row.late_fee, owed(row)]);
  }
  assert.deepEqual(states, [["scheduled", 250, 1250], ["scheduled", 250, 1250], ["scheduled", 250, 1250], ["failed", 250, 1250]]);
  assert.equal(row.next_attempt_at, null);
});

test("a refund on a plan comes from the payments made, newest first, and never more than them", () => {
  const paid = [{ intent: "a", paid: 2000, refunded: 0 }, { intent: "b", paid: 2700, refunded: 700 }];
  assert.equal(paidSoFar(paid), 4000);
  assert.deepEqual(spreadRefund(paid, 2500).map((p) => [p.intent, p.amount]), [["b", 2000], ["a", 500]]);
  assert.equal(spreadRefund(paid, 4001), null);
});

test("other currencies convert at the organiser's rate and refund what was charged", () => {
  const own = { payments: { currency: "usd" }, currencies: [{ code: "EUR", rate: 0.92 }, { code: "USD", rate: 1 }, { code: "JPY", rate: 151.3 }, { code: "bad" }] };
  const [eur, jpy] = buyerCurrencies(own);
  assert.deepEqual([eur.code, jpy.code], ["eur", "jpy"]);
  assert.equal(convertMinor(10001, "usd", eur), 9201);
  assert.equal(convertMinor(10001, "usd", jpy), 15132);
  const parts = [3333, 3333, 3335];
  let before = 0;
  const back = parts.map((amount) => {
    const share = chargedShare({ charge: 9201, total: 10001, refundedBefore: before, amount });
    before += amount;
    return share;
  });
  assert.equal(back.reduce((a, b) => a + b, 0), 9201);
});
