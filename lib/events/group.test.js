import test from "node:test";
import assert from "node:assert/strict";

import { maxOrderQty, orderLimitMessage } from "./group.js";

test("an order holds 10 tickets unless group sales raise it for that ticket", () => {
  assert.equal(maxOrderQty({}, "a"), 10);
  const event = { ticketRules: { groupPurchase: true }, groupPurchase: { eligibleTickets: ["a"], maxSeats: 24 } };
  assert.equal(maxOrderQty(event, "a"), 24);
  assert.equal(maxOrderQty(event, "b"), 10);
  assert.equal(maxOrderQty({ ...event, groupPurchase: {} }, "b"), 50);
});

test("the limit reads as one plain sentence", () => {
  assert.equal(orderLimitMessage(10), "You can buy up to 10 tickets in one order.");
  assert.equal(orderLimitMessage(1), "You can buy up to 1 ticket in one order.");
});
