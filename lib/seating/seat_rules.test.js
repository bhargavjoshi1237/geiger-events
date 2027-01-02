import { test } from "node:test";
import assert from "node:assert/strict";

import { chairNote, isOnSale, restrictedNote, seatLine } from "./seat_rules.js";

const seat = (rowLabel, seatLabel, kind = "standard") => ({ sectionId: "s1", rowLabel, seatLabel, kind });

test("house and inactive seats aren't on sale; the rest are", () => {
  assert.equal(isOnSale({ kind: "house" }), false);
  assert.equal(isOnSale({ kind: "standard", active: false }), false);
  assert.equal(isOnSale(null), false);
  for (const kind of ["standard", "wheelchair", "companion", "obstructed", undefined]) assert.equal(isOnSale({ kind }), true);
});

test("the restricted note names the seats only when it's some of them", () => {
  assert.equal(restrictedNote([seat("F", "1"), seat("F", "2")]), "");
  assert.equal(restrictedNote([seat("F", "1", "obstructed")]), "Restricted view");
  assert.equal(
    restrictedNote([seat("F", "1"), seat("F", "2", "obstructed")]),
    "Restricted view: row F seat 2",
  );
  assert.equal(restrictedNote(), "");
});

test("seats read as one line with their section's name", () => {
  const line = seatLine([seat("F", "12"), seat("F", "13")], [{ id: "s1", name: "A" }]);
  assert.match(line, /A/);
  assert.match(line, /12, 13/);
  assert.equal(seatLine([], []), "");
});

test("a chair's own note is read out, after the restricted view when it has one", () => {
  const noted = (row, label, kind, note) => ({ ...seat(row, label, kind), note });
  assert.equal(chairNote(noted("F", "1", "obstructed", " Pillar on the left ")), "Restricted view: Pillar on the left");
  assert.equal(chairNote(noted("F", "1", "standard", "Extra legroom")), "Extra legroom");
  assert.equal(chairNote(seat("F", "1")), "");
  for (const note of ["Restricted view", "restricted view.", ""]) assert.equal(chairNote(noted("F", "1", "obstructed", note)), "Restricted view");
  assert.equal(chairNote(noted("F", "1", "obstructed", "Restricted view - pillar")), "Restricted view: pillar");
  assert.equal(restrictedNote([noted("F", "1", "obstructed", "Pillar on the left")]), "Restricted view: Pillar on the left");
  assert.equal(
    restrictedNote([seat("F", "1"), noted("F", "2", "obstructed", "Pillar"), noted("F", "3", "standard", "Extra legroom"), seat("F", "4", "obstructed")]),
    "Restricted view: Pillar (row F seat 2); Restricted view: row F seat 4; Extra legroom (row F seat 3)",
  );
  assert.equal(restrictedNote([noted("F", "1", "standard", "Aisle"), noted("F", "2", "standard", "Aisle")]), "Aisle");
});
