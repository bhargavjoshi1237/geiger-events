import test from "node:test";
import assert from "node:assert/strict";

import { memberBenefits } from "./benefits.js";
import { extendedExpiry, planExpiry } from "./periods.js";

test("a period ends on the same day, or the month's last", () => {
  assert.equal(planExpiry("monthly", new Date("2026-01-31T08:00:00Z")), "2026-02-28T08:00:00.000Z");
  assert.equal(planExpiry("yearly", new Date("2028-02-29T00:00:00Z")), "2029-02-28T00:00:00.000Z");
  assert.equal(planExpiry("one-time"), null);
});

test("a renewal only ever moves the end later", () => {
  const paid = Date.parse("2026-03-01T00:00:00Z") / 1000;
  assert.equal(extendedExpiry("2026-02-01T00:00:00Z", paid), "2026-03-01T00:00:00.000Z");
  assert.equal(extendedExpiry("2026-04-01T00:00:00Z", paid), null);
  assert.equal(extendedExpiry("2026-02-01T00:00:00Z", 0), null);
});

test("only a plan in force counts, and the best discount wins", () => {
  const now = new Date("2026-06-01T00:00:00Z");
  const plan = (id, percent) => ({ id, name: id, config: { discountPercent: percent, applyToAllEvents: true } });
  const member = (over) => ({ status: "Active", startedAt: "2026-01-01", expiresAt: "2027-01-01", plan: plan("silver", 10), ...over });
  assert.equal(memberBenefits({}, [member({ expiresAt: "2026-05-01" })], { now }), null);
  assert.equal(memberBenefits({}, [member({ startedAt: "2026-07-01" })], { now }), null);
  assert.equal(memberBenefits({}, [member({ status: "Cancelled" })], { now }), null);
  const best = memberBenefits({}, [member({}), member({ plan: plan("gold", 25) })], { now });
  assert.deepEqual([best.planName, best.percent], ["gold", 25]);
  const optIn = member({ plan: { id: "x", name: "x", config: { discountPercent: 15, applyToAllEvents: false } } });
  assert.equal(memberBenefits({}, [optIn], { now }).percent, 0);
  assert.equal(memberBenefits({ attached: { membership: ["x"] } }, [optIn], { now }).percent, 15);
});
