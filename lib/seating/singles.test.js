import { test } from "node:test";
import assert from "node:assert/strict";

import { rowBlocks, strandedMessage, strandedSeats } from "./singles.js";

const section = { id: "s", x: 0, y: 0, width: 50, height: 10 };
// "o" open, "x" gone, "w" an open wheelchair space, " " an aisle.
const row = (plan, rowLabel = "A") => {
  const seats = [];
  [...plan].forEach((c, i) => {
    if (c !== " ") seats.push({ id: `${rowLabel}${i}`, sectionId: "s", rowLabel, seatLabel: String(i), x: i * 2, y: 5, kind: c === "w" ? "wheelchair" : "standard", gone: c === "x" });
  });
  return seats;
};
const stranded = (plan, picks, extra = {}) =>
  strandedSeats({ seats: row(plan), sections: [section], chosenIds: picks.map((i) => `A${i}`), isOpen: (s) => !s.gone, ...extra }).map((s) => s.id);

test("a gap of one is refused when moving along avoids it", () => {
  assert.deepEqual(stranded("oooooo", [1, 2]), ["A0"]);
  assert.deepEqual(stranded("oooooo", [0, 1]), []);
  assert.deepEqual(stranded("oooooo", [2, 3]), []);
  assert.deepEqual(stranded("oooooo", [0, 2]), ["A1"]);
});

test("a gap nobody could avoid is allowed", () => {
  assert.deepEqual(stranded("ooo", [0, 1]), []);
  assert.deepEqual(stranded("ooo", [0, 2]), []);
  assert.deepEqual(stranded("xoox", [1]), []);
});

test("sold seats and aisles both end a run", () => {
  assert.deepEqual(stranded("ooxoooo", [3, 4]), []);
  assert.deepEqual(stranded("ooxoooo", [4, 5]).length, 2);
  assert.deepEqual(stranded("oooo oooo", [2, 3]), []);
  assert.deepEqual(stranded("oooo oooo", [1, 2]), ["A0", "A3"]);
  assert.deepEqual(rowBlocks(row("oooo oooo"), section).map((b) => b.length), [4, 4]);
});

test("seats that were already alone, and accessible spaces, don't count", () => {
  assert.deepEqual(stranded("oxoooo", [2, 3]), []);
  assert.deepEqual(stranded("wooooo", [1, 2]), []);
});

test("each row is judged on its own", () => {
  const seats = [...row("oooooo", "A"), ...row("oooooo", "B")];
  const got = strandedSeats({ seats, sections: [section], chosenIds: ["A0", "B1"], isOpen: () => true });
  assert.deepEqual(got.map((s) => s.id), ["B0"]);
});

test("a row given out of order, or turned round, is still read across", () => {
  assert.deepEqual(stranded("oooooo", [1, 2], { seats: row("oooooo").reverse() }), ["A0"]);
  const upright = row("oooooo").map((s) => ({ ...s, x: 25, y: s.x }));
  const turned = strandedSeats({ seats: upright, sections: [{ ...section, rotation: 90 }], chosenIds: ["A1", "A2"], isOpen: () => true });
  assert.deepEqual(turned.map((s) => s.id), ["A0"]);
});

test("the message names the seat", () => {
  assert.equal(strandedMessage([]), "");
  assert.match(strandedMessage([{ rowLabel: "C", seatLabel: "4" }]), /row C seat 4 on its own/);
  assert.match(strandedMessage([{}, {}]), /single seats/);
});
