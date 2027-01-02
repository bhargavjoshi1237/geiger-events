import assert from "node:assert/strict";
import test from "node:test";

import { claimHours, offerState, planOffers } from "./waitlist_rules.js";

const now = new Date("2026-03-07T20:00:00Z");
const rules = { autoPromote: true, claimWindowHours: 24, notify: true };
const queue = [
  { id: "c", party: 1, position: 3 },
  { id: "a", party: 2, position: 1 },
  { id: "b", party: 1, position: 2 },
];
const ids = (offers) => offers.map((o) => o.id);

test("places go in line order and never past the room there is", () => {
  assert.deepEqual(ids(planOffers({ open: 3, queue, rules, now })), ["a", "b"]);
  assert.deepEqual(ids(planOffers({ open: 4, queue, rules, now })), ["a", "b", "c"]);
  assert.deepEqual(planOffers({ open: 0, queue, rules, now }), []);
});

test("a party that doesn't fit lets the next one through", () => {
  assert.deepEqual(ids(planOffers({ open: 1, queue, rules, now })), ["b"]);
});

test("nothing happens until the organizer turns it on", () => {
  assert.deepEqual(planOffers({ open: 3, queue, rules: { ...rules, autoPromote: false }, now }), []);
  assert.deepEqual(planOffers({ open: 3, queue, rules: undefined, now }), []);
});

test("an event whose limit was removed lets everyone in", () => {
  assert.deepEqual(ids(planOffers({ open: null, queue, rules, now })), ["a", "b", "c"]);
});

test("the claim window counts real hours, across a clock change too", () => {
  assert.equal(planOffers({ open: 1, queue, rules, now })[0].expiresAt, "2026-03-08T20:00:00.000Z");
});

test("without a window, or without an email, the place is theirs at once", () => {
  assert.equal(planOffers({ open: 1, queue, rules: { ...rules, claimWindowHours: 0 }, now })[0].expiresAt, null);
  assert.equal(planOffers({ open: 1, queue, rules: { ...rules, notify: false }, now })[0].expiresAt, null);
  assert.equal(planOffers({ open: 1, queue: [{ ...queue[2], hasEmail: false }], rules, now })[0].expiresAt, null);
  assert.equal(planOffers({ open: 1, queue, rules, hold: false, now })[0].expiresAt, null);
  assert.equal(claimHours({ claimWindowHours: "soon" }), 0);
  assert.equal(claimHours({}), 24);
  assert.equal(claimHours({ claimWindowHours: 9999 }), 720);
});

test("someone already holding an offer isn't offered another", () => {
  const held = [{ ...queue[1], claimExpiresAt: "2026-03-08T00:00:00Z" }, queue[2]];
  assert.deepEqual(ids(planOffers({ open: 5, queue: held, rules, now })), ["b"]);
});

test("people without a position go by when they joined", () => {
  const late = [{ id: "y", party: 1, createdAt: "2026-01-02" }, { id: "x", party: 1, createdAt: "2026-01-01" }, { id: "p", party: 1, position: 9 }];
  assert.deepEqual(ids(planOffers({ open: 2, queue: late, rules, now })), ["p", "x"]);
});

test("offer state", () => {
  assert.equal(offerState({ status: "Waitlisted", claimExpiresAt: "2026-03-08T00:00:00Z" }, now), "held");
  assert.equal(offerState({ status: "Waitlisted", claimExpiresAt: "2026-03-07T00:00:00Z" }, now), "expired");
  assert.equal(offerState({ status: "Waitlisted" }, now), "");
  assert.equal(offerState({ status: "Confirmed", claimExpiresAt: "2026-03-08T00:00:00Z" }, now), "");
});
