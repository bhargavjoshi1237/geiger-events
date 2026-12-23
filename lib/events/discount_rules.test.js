import { test } from "node:test";
import assert from "node:assert/strict";

import { couponRejection, discountAmountFor, resolveReward } from "./discount_rules.js";

const tenPercent = { discountType: "percent", value: 10, applyPer: "order" };

test("a code with no maximum takes its full amount off", () => {
  for (const maxDiscount of [null, undefined, ""]) assert.equal(discountAmountFor(tenPercent, { base: 100, maxDiscount }), 10);
  assert.equal(discountAmountFor(tenPercent, { base: 100, maxDiscount: 5 }), 5);
  assert.equal(discountAmountFor(tenPercent, { base: 100, maxDiscount: "5" }), 5);
  assert.equal(discountAmountFor(tenPercent, { base: 100, maxDiscount: 0 }), 0);
});

test("blank quantity limits don't rule anyone out", () => {
  assert.equal(couponRejection({ minQty: null, maxQty: "" }, { qty: 3 }), null);
  assert.equal(couponRejection({ maxQty: 2 }, { qty: 3 }), "max_qty");
  const rules = [{ id: "r", minQty: 2, maxQty: null, discountType: "flat", value: 5 }];
  assert.equal(resolveReward({ ...tenPercent, rules }, { qty: 3 }).ruleId, "r");
  assert.equal(resolveReward({ ...tenPercent, rules }, { qty: 1 }).ruleId, null);
});
