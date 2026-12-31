import test from "node:test";
import assert from "node:assert/strict";

import { connectResult } from "./connect_result.js";

test("coming back from Square or PayPal says how it went", () => {
  assert.deepEqual(connectResult({ provider: "square" }, { status: "active" }), { ok: true, message: "Square is connected." });
  assert.equal(connectResult({ provider: "paypal" }, { status: "action_required", notice: "Confirm your email address in PayPal." }).message, "Confirm your email address in PayPal.");
  assert.deepEqual(connectResult({ provider: "paypal", problem: "denied" }), { ok: false, message: "PayPal wasn't connected." });
  // Whatever stands in the address, only our own words are shown.
  assert.equal(connectResult({ provider: "square", problem: "constructor" }).message, "Couldn't connect Square. Please try again.");
  assert.doesNotMatch(connectResult({ provider: "evil", problem: "x" }).message, /evil/);
});
