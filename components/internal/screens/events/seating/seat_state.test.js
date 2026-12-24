import { test } from "node:test";
import assert from "node:assert/strict";

import { buildSeatIndex } from "./selection.js";
import { fallbackText, mainLevel, seatFacts, skippedText } from "./seat_state.js";

const index = buildSeatIndex({
  sections: [{ id: "a", name: "A" }, { id: "b", name: "B" }],
  seats: [1, 2, 3, 4, 5, 6].map((n) => ({ id: `a${n}`, sectionId: "a", rowLabel: n < 4 ? "1" : "2", seatLabel: String(n), kind: n === 6 ? "house" : "standard" }))
    .concat([{ id: "b1", sectionId: "b", rowLabel: "1", seatLabel: "1" }]),
});
const tickets = [{ id: 1, name: "Adult" }, { id: "2", name: "Child" }];
const seating = {
  sectionTiers: { a: 1 },
  levels: [{ id: "gold", name: "Gold", ticketIds: ["1", "2"] }, { id: "silver", name: "Silver", ticketIds: [] }],
  holds: [{ id: "press", name: "Press", color: "#30a890" }],
};
const assignments = [
  { id: "x1", seatId: "a1", status: "sold" },
  { id: "x2", seatId: "a2", status: "comp" },
  { id: "x3", seatId: "a3", status: "blocked", holdId: "press" },
  { id: "x4", seatId: "a4", status: "blocked", holdId: "gone" },
  { id: "x5", seatId: "elsewhere", status: "sold" },
];
const paint = [
  { sectionId: "a", rowLabel: "1", seatId: null, levelId: "gold" },
  { sectionId: "b", rowLabel: null, seatId: null, levelId: "gold" },
];
const facts = seatFacts({ index, assignments, taken: new Set(["a1", "a2", "a3", "a4", "a5"]), paint, seating, tickets });
const seat = (id) => index.seatById.get(id);

test("every seat has one status and the counts add up", () => {
  assert.deepEqual(facts.counts, { open: 1, house: 1, held: 2, sold: 1, given: 1, checkout: 1, total: 7 });
  assert.equal(facts.statusOf(seat("a5")), "checkout");
  assert.equal(facts.statusOf(seat("a6")), "house");
  assert.equal(facts.sectionCounts.get("b").open, 1);
});

test("a hold type that's gone leaves a plain hold", () => {
  assert.deepEqual(facts.seatsByHold.get("press").map((s) => s.id), ["a3"]);
  assert.deepEqual(facts.seatsByHold.get("").map((s) => s.id), ["a4"]);
  assert.equal(facts.holdOf(seat("a3")).name, "Press");
  assert.equal(facts.holdOf(seat("a4")), null);
});

test("levels count their seats and sales; the rest are counted by their section's ticket", () => {
  assert.deepEqual(facts.levelCounts.get("gold"), { seats: 4, sold: 1 });
  assert.deepEqual(facts.levelCounts.get("silver"), { seats: 0, sold: 0 });
  assert.deepEqual([...facts.plainCounts], [["1", { seats: 3, sold: 0 }]]);
  assert.equal(facts.sectionTicket.get("a"), "1");
  assert.equal(facts.sectionTicket.has("b"), false);
  assert.equal(mainLevel(facts, "b").name, "Gold");
});

test("deleting a level says where its seats go", () => {
  assert.equal(
    fallbackText({ index, seating, paint, tickets, levelId: "gold" }),
    "3 seats go back to Adult, their section's ticket. 1 seat won't be for sale, because its section has no ticket.",
  );
  assert.equal(fallbackText({ index, seating, paint, tickets, levelId: "silver" }), "");
});

test("skipped seats are explained, unless the map was out of date", () => {
  assert.equal(skippedText(0), "");
  assert.equal(skippedText(3, { sold: 2, checkout: 1 }), "3 seats were skipped: 2 sold or given away, 1 in someone's checkout.");
  assert.equal(skippedText(1, { sold: 0, checkout: 0 }), "1 seat was skipped: sold or in someone's checkout.");
});
