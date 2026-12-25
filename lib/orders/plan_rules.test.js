import test from "node:test";
import assert from "node:assert/strict";

import { planProgress } from "./plan_rules.js";

const plan = (...rows) => planProgress(rows.map(([status, attempts = 0], i) => ({ number: i + 1, amount: 33.33, status, attempts })));

test("a plan shows what's paid and the next payment", () => {
  const p = plan(["paid"], ["scheduled"], ["scheduled"]);
  assert.deepEqual([p.status, p.total, p.paid, p.next.number, p.refused], ["running", 99.99, 33.33, 2, null]);
  assert.deepEqual([plan(["paid"], ["paid"]).status, plan(["paid"], ["paid"]).next], ["done", null]);
});

test("a refused payment is pointed out while it's retried and after the last try", () => {
  const retrying = plan(["paid"], ["scheduled", 1], ["scheduled"]);
  assert.deepEqual([retrying.status, retrying.refused.number], ["retrying", 2]);
  assert.deepEqual([plan(["paid"], ["failed", 4]).status, plan(["paid"], ["cancelled"]).status], ["failed", "stopped"]);
});
