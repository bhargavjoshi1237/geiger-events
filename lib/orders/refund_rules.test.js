import test from "node:test";
import assert from "node:assert/strict";

import { ApiError } from "../staff_access/errors.js";
import { refundProblem, unrecordedRefund } from "./refund_rules.js";

const refund = (id, extra = {}) => ({ id, status: "succeeded", metadata: { orderId: "o1" }, ...extra });

test("a refund that went out but wasn't saved is found before another is sent", () => {
  assert.equal(unrecordedRefund([refund("re_1"), refund("re_2")], "o1", ["re_1"]).id, "re_2");
  assert.equal(unrecordedRefund([refund("re_1", { status: "pending" })], "o1", []).id, "re_1");
});

test("saved, failed and other people's refunds are left alone", () => {
  const list = [refund("re_1"), refund("re_2", { status: "failed" }), refund("re_3", { metadata: {} }), refund("re_4", { metadata: { orderId: "o2" } })];
  assert.equal(unrecordedRefund(list, "o1", ["re_1"]), null);
  assert.equal(unrecordedRefund(undefined, "o1", []), null);
});

test("only a clear refusal says nothing was sent", () => {
  assert.match(refundProblem({ code: "balance_insufficient" }).message, /balance is too low/);
  assert.match(refundProblem({ type: "StripeInvalidRequestError" }).message, /nothing was sent/);
  const unclear = refundProblem({ type: "StripeConnectionError" });
  assert.equal(unclear.status, 502);
  assert.doesNotMatch(unclear.message, /nothing/i);
  const own = new ApiError("x", 409, "Kept");
  assert.equal(refundProblem(own), own);
});
