import assert from "node:assert/strict";
import test from "node:test";

import { creditGauge, creditRows, usedCredits } from "./credits.js";

test("the credits bar is full with everything left, and warns before it runs out", () => {
  assert.deepEqual(creditGauge({ allowance: 1000, extra: 200, left: 1200 }), { share: 1, low: false });
  assert.deepEqual(creditGauge({ allowance: 1000, extra: 0, left: 500 }), { share: 0.5, low: false });
  assert.deepEqual(creditGauge({ allowance: 0, extra: 50, left: 50 }), { share: 0.5, low: false });
  assert.deepEqual(creditGauge({ allowance: 1000, extra: 0, left: 10 }), { share: 0.01, low: true });
  assert.deepEqual(creditGauge({ left: -3 }), { share: 0, low: true });
});

test("the balance is only broken down when there is a plan", () => {
  assert.deepEqual(creditRows({ allowance: 0, extra: 1186, left: 1186 }), []);
  assert.deepEqual(creditRows(null), []);
  assert.deepEqual(creditRows({ allowance: 1000, used: 400, extra: 50, left: 650 }), [["Left in your plan", "600 of 1,000"], ["Extra credits", "50"]]);
});

test("a reply shows what it used, and nothing when that isn't known", () => {
  assert.deepEqual(usedCredits(0.42), { short: "0.4", label: "Used 0.4 credits" });
  assert.deepEqual(usedCredits(1.02), { short: "1", label: "Used 1 credit" });
  assert.deepEqual(usedCredits(1234.5), { short: "1,234.5", label: "Used 1,234.5 credits" });
  assert.deepEqual(usedCredits(0.01), { short: "<0.1", label: "Used under 0.1 credits" });
  assert.equal(usedCredits(0), null);
  assert.equal(usedCredits(null), null);
});
