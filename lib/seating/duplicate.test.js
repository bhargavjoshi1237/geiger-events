import { test } from "node:test";
import assert from "node:assert/strict";

import { copyMap, copyOffset, duplicateSections, nextSectionName } from "./duplicate.js";

test("a copy takes the next name along that is free", () => {
  const next = (name, ...taken) => nextSectionName(name, [name, ...taken]);
  assert.equal(next("Section A"), "Section B");
  assert.equal(next("Section A", "section b", "Section C"), "Section D");
  assert.equal(next("Section Z"), "Section AA");
  assert.equal(next("A"), "B");
  assert.equal(next("Table 9", "Table 10"), "Table 11");
  assert.equal(next("Block 09"), "Block 10");
  assert.equal(next("Balcony"), "Balcony 2");
  assert.equal(next("Balcony", "Balcony 2"), "Balcony 3");
  assert.equal(next("Box of"), "Box of 2");
  assert.equal(next(""), "Section 2");
});

const at = (x, y, width = 20, height = 10) => ({ x, y, width, height });

test("a copy goes to the right, then below, then a little across", () => {
  assert.deepEqual(copyOffset([at(10, 10)]), { dx: 22, dy: 0 });
  assert.deepEqual(copyOffset([at(70, 10)]), { dx: 0, dy: 12 });
  assert.deepEqual(copyOffset([at(10, 10), at(40, 10)]), { dx: 0, dy: 12 });
  assert.deepEqual(copyOffset([at(0, 0, 100, 100)]), { dx: 4, dy: 0 });
});

test("a copied section has chairs of its own, with their types, notes and pairs", () => {
  let n = 0;
  const section = { id: "s1", name: "Section A", ...at(10, 10), sortOrder: 0, viewUrl: "u", viewPath: "p", layout: { rows: 1 } };
  const other = { id: "s2", name: "Section B", ...at(60, 60), sortOrder: 4 };
  const seats = [
    { id: "w", sectionId: "s1", rowLabel: "A", seatLabel: "1", x: 12, y: 12, kind: "wheelchair", companionOf: null, note: "Ramp" },
    { id: "c", sectionId: "s1", rowLabel: "A", seatLabel: "2", x: 14, y: 12, kind: "companion", companionOf: "w", note: "" },
    { id: "x", sectionId: "s2", rowLabel: "A", seatLabel: "1", x: 62, y: 62, kind: "standard", companionOf: null },
  ];
  const copy = duplicateSections([section], seats, [section, other], () => `new${(n += 1)}`);
  assert.deepEqual(copy.sections, [{ ...section, id: "new1", name: "Section C", x: 32, sortOrder: 5, viewUrl: "", viewPath: "" }]);
  assert.deepEqual(copy.seats.map((s) => [s.id, s.sectionId, s.x, s.kind, s.companionOf, s.note]), [
    ["new2", "new1", 34, "wheelchair", null, "Ramp"],
    ["new3", "new1", 36, "companion", "new2", ""],
  ]);
});

test("a copied map is the same room with nothing shared", () => {
  let n = 0;
  const sections = [{ id: "s1", seatMapId: "m1", name: "Stalls", ...at(10, 10), viewUrl: "u", viewPath: "p" }, { id: "s2", seatMapId: "m1", name: "Pit", kind: "ga", ...at(40, 10), viewUrl: "", viewPath: "" }];
  const seats = [
    { id: "w", seatMapId: "m1", sectionId: "s1", x: 12, y: 12, kind: "wheelchair", companionOf: "c", note: "Ramp", active: true },
    { id: "c", seatMapId: "m1", sectionId: "s1", x: 14, y: 12, kind: "companion", companionOf: null, note: "", active: false },
  ];
  const copy = copyMap(sections, seats, "m2", () => `new${(n += 1)}`);
  assert.deepEqual(copy.sections, [{ ...sections[0], id: "new1", seatMapId: "m2", viewUrl: "", viewPath: "" }, { ...sections[1], id: "new2", seatMapId: "m2" }]);
  assert.deepEqual(copy.seats, [{ ...seats[0], id: "new3", seatMapId: "m2", sectionId: "new1", companionOf: "new4" }, { ...seats[1], id: "new4", seatMapId: "m2", sectionId: "new1" }]);
});
