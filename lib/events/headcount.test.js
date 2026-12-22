import test from "node:test";
import assert from "node:assert/strict";

import { ordersWithoutRegistration } from "./headcount.js";

test("an order counts only when its buyer has no registration for that event", () => {
  const orders = [
    { id: 1, eventId: "a", email: "Ann@x.c" },
    { id: 2, eventId: "b", email: "ann@x.c" },
    { id: 3, eventId: "a", email: "door@x.c" },
  ];
  const left = ordersWithoutRegistration(orders, [{ eventId: "a", email: "ann@x.c " }]);
  assert.deepEqual(left.map((o) => o.id), [2, 3]);
});
