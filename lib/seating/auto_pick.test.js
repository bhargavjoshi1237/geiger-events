import { test } from "node:test";
import assert from "node:assert/strict";

import { pickBestBlock } from "./auto_pick.js";

const SECTIONS = [
  { id: "s1", name: "1", kind: "seated", x: 0, y: 0, width: 50, height: 20, rotation: 0 },
  { id: "s2", name: "2", kind: "seated", x: 50, y: 0, width: 50, height: 20, rotation: 0 },
  { id: "pit", name: "Pit", kind: "ga", x: 0, y: 40, width: 50, height: 20, capacity: 50 },
];
const TICKET = { id: 1, name: "Standard", price: 40 };

const row = (sectionId, rowLabel, kinds) =>
  kinds.map((kind, i) => ({ id: `${sectionId}${rowLabel}${i + 1}`, sectionId, rowLabel, seatLabel: String(i + 1), x: i, y: 5, kind }));

const pick = (seats, quantity, extra = {}) =>
  pickBestBlock({ sections: SECTIONS, seats, sectionTiers: { s1: "1", s2: "2", pit: "1" }, ticket: TICKET, quantity, aspect: 1, ...extra });

test("the best row that fits is picked, for this ticket only", () => {
  const seats = [...row("s1", "A", Array(4).fill("standard")), ...row("s1", "B", Array(4).fill("standard")), ...row("s2", "A", Array(4).fill("standard"))];
  const quality = { "s1::A": { score: 0.3 }, "s1::B": { score: 0.6 }, "s2::A": { score: 1 } };
  const { offer, reason } = pick(seats, 2, { quality });
  assert.equal(offer.id, "s1::B");
  assert.equal(offer.seatIds.length, 2);
  assert.equal(reason, "");
});

test("nothing is picked when no row has enough together", () => {
  const seats = row("s1", "A", Array(3).fill("standard"));
  assert.deepEqual(pick(seats, 4), { offer: null, reason: "none" });
  assert.deepEqual(pick(seats, 2, { taken: new Set(["s1A2"]) }), { offer: null, reason: "none" });
  assert.deepEqual(pick([], 1), { offer: null, reason: "none" });
});

test("accessible spaces are never handed out, and house seats never sold", () => {
  const mixed = row("s1", "A", ["wheelchair", "companion", "standard", "standard"]);
  assert.deepEqual(pick(mixed, 2).offer.seatIds, ["s1A3", "s1A4"]);
  assert.deepEqual(pick(mixed, 3), { offer: null, reason: "accessible" });
  assert.deepEqual(pick(row("s1", "A", ["house", "house"]), 1), { offer: null, reason: "none" });
});

test("a clear view beats a restricted one when rows are otherwise equal", () => {
  const seats = [...row("s1", "A", ["obstructed", "obstructed"]), ...row("s1", "B", ["standard", "standard"])];
  assert.equal(pick(seats, 2).offer.id, "s1::B");
  // Still sold when it's all there is, and flagged.
  assert.equal(pick(seats.slice(0, 2), 2).offer.restricted, true);
});

const LEVELS = [
  { id: "gold", name: "Gold", ticketIds: ["9", "1"] },
  { id: "side", name: "Side", ticketIds: ["9"] },
];

test("chairs are picked by the level that sells the ticket, wherever they are", () => {
  const seats = [...row("s1", "A", Array(4).fill("standard")), ...row("s2", "A", Array(4).fill("standard"))];
  const paint = [
    { sectionId: "s1", rowLabel: null, seatId: null, levelId: "side" },
    { sectionId: "s2", rowLabel: "A", seatId: null, levelId: "gold" },
  ];
  const { offer } = pick(seats, 2, { levels: LEVELS, paint });
  assert.deepEqual([offer.sectionId, offer.ticketId, offer.price], ["s2", 1, 40]);
  assert.deepEqual(pick(seats.slice(0, 4), 2, { levels: LEVELS, paint }), { offer: null, reason: "none" });
});

test("with no lone seats, the pick never leaves one", () => {
  const five = row("s1", "A", Array(5).fill("standard"));
  assert.deepEqual(pick(five, 3).offer.seatIds, ["s1A2", "s1A3", "s1A4"]);
  assert.notDeepEqual(pick(five, 3, { noSingles: true }).offer.seatIds, ["s1A2", "s1A3", "s1A4"]);
  assert.equal(pick(row("s1", "A", Array(3).fill("standard")), 2, { noSingles: true }).offer.seatIds.length, 2);
});
