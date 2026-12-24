import { test } from "node:test";
import assert from "node:assert/strict";

import { buildTickets } from "./tickets.js";

test("a ticket keeps the codes it accepts, so the checkout can offer the code box", () => {
  const tickets = [{ id: "a", name: "Entry", price: 45, discountIds: ["c1"] }, { id: "b", name: "Door", price: 50 }];
  assert.deepEqual(buildTickets({ tickets }).map((t) => t.discountIds), [["c1"], []]);
  assert.deepEqual(buildTickets({ tickets: [] }, tickets).map((t) => t.discountIds), [["c1"], []]);
});
