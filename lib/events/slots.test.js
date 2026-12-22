import test from "node:test";
import assert from "node:assert/strict";

import { donationProblem } from "./donation.js";
import { slotBookingStatus } from "./slots.js";

test("a time slot is only offered when the whole order fits", () => {
  const slot = { id: "a", capacity: 5, maxPerOrder: 3, allowedTickets: "all" };
  const reason = (qty, sold) => slotBookingStatus(slot, { qty, slotsSold: { a: sold } }).reason;
  assert.equal(reason(2, 3), undefined);
  assert.equal(reason(3, 3), "full");
  assert.equal(reason(4, 0), "limit");
});

test("a donation must reach the organiser's minimum, and only a required one can't be skipped", () => {
  const event = { donation: { minAmount: 5 }, payments: { currency: "gbp" } };
  assert.equal(donationProblem(event, 0), "");
  assert.match(donationProblem(event, 2), /£5/);
  assert.equal(donationProblem(event, 5), "");
  assert.notEqual(donationProblem({ donation: { minAmount: 5, required: true } }, 0), "");
});
