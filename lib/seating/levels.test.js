import { test } from "node:test";
import assert from "node:assert/strict";

import { inAnyLevel, seatPricing } from "./levels.js";

const seating = {
  sectionTiers: { a: "plain", b: 7 },
  levels: [
    { id: "gold", name: "Gold", ticketIds: ["adult", "child"] },
    { id: "silver", name: "Silver", ticketIds: ["adult"] },
  ],
};
const seat = (id, sectionId = "a", rowLabel = "A") => ({ id, sectionId, rowLabel });

test("without paint a seat sells under its section's ticket", () => {
  const { ticketIdsOf, levelOf } = seatPricing({ seating });
  assert.deepEqual(ticketIdsOf(seat("1")), ["plain"]);
  assert.deepEqual(ticketIdsOf(seat("1", "b")), ["7"]);
  assert.deepEqual(ticketIdsOf(seat("1", "z")), []);
  assert.equal(levelOf(seat("1")), null);
});

test("the nearest paint wins", () => {
  const paint = [
    { sectionId: "a", rowLabel: null, seatId: null, levelId: "gold" },
    { sectionId: "a", rowLabel: "B", seatId: null, levelId: "silver" },
    { sectionId: "a", rowLabel: null, seatId: "s9", levelId: "silver" },
    { sectionId: "a", rowLabel: null, seatId: "s8", levelId: "gold" },
  ];
  const { levelOf } = seatPricing({ seating, paint });
  assert.equal(levelOf(seat("1")).id, "gold");
  assert.equal(levelOf(seat("1", "a", "B")).id, "silver");
  assert.equal(levelOf(seat("s9")).id, "silver");
  assert.equal(levelOf(seat("s8", "a", "B")).id, "gold");
  assert.equal(levelOf({ seatId: "s9", sectionId: "a", rowLabel: "A" }).id, "silver");
});

test("paint from a deleted level falls back, and a row with no letter still counts as a row", () => {
  const { ticketIdsOf, levelOf } = seatPricing({
    seating,
    paint: [
      { sectionId: "a", rowLabel: null, seatId: "1", levelId: "gone" },
      { sectionId: "b", rowLabel: "", seatId: null, levelId: "gold" },
    ],
  });
  assert.deepEqual(ticketIdsOf(seat("1")), ["plain"]);
  assert.equal(levelOf(seat("2", "b", "")).id, "gold");
});

test("tickets the event no longer has are left out", () => {
  const paint = [{ sectionId: "a", rowLabel: null, seatId: null, levelId: "gold" }];
  assert.deepEqual(seatPricing({ seating, paint, tickets: [{ id: "child" }] }).ticketIdsOf(seat("1")), ["child"]);
  assert.deepEqual(seatPricing({ seating, paint, tickets: [] }).ticketIdsOf(seat("1")), []);
});

test("a ticket only a level sells is still a seated ticket", () => {
  assert.equal(inAnyLevel(seating, "child"), true);
  assert.equal(inAnyLevel(seating, "plain"), false);
  assert.equal(inAnyLevel({}, "child"), false);
});
