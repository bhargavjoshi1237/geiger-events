import { test } from "node:test";
import assert from "node:assert/strict";

import { buildSeatIndex, describeChoice, seatName, selectionTargets, toggleSeats, wholeRows } from "./selection.js";

const sections = [{ id: "orch", name: "Orchestra" }, { id: "101", name: "101" }];
const make = (sectionId, rows, across) =>
  rows.flatMap((rowLabel) => Array.from({ length: across }, (_, i) => ({ id: `${sectionId}-${rowLabel}${i + 1}`, sectionId, rowLabel, seatLabel: String(i + 1) })));
const seats = [...make("orch", ["A", "B", "C"], 4), ...make("101", ["1", "2", "10"], 2)];
const index = buildSeatIndex({ sections, seats });
const ids = (...list) => new Set(list);
const rowIds = (sectionId, rowLabel) => seats.filter((s) => s.sectionId === sectionId && s.rowLabel === rowLabel).map((s) => s.id);

test("rows and seats are kept in reading order", () => {
  assert.deepEqual(index.rowsBySection.get("101").map((r) => r.rowLabel), ["1", "2", "10"]);
  assert.equal(seatName(index, index.seatById.get("orch-B3")), "Orchestra B3");
  assert.equal(seatName(index, index.seatById.get("101-101")), "101 10-1");
});

test("a whole section is sent as one section and a whole row as one row", () => {
  const chosen = ids(...make("orch", ["A", "B", "C"], 4).map((s) => s.id), ...rowIds("101", "2"), "101-11");
  assert.deepEqual(selectionTargets(index, chosen), { sectionIds: ["orch"], rows: [{ sectionId: "101", rowLabel: "2" }], seatIds: ["101-11"] });
});

test("rows without a label are sent seat by seat", () => {
  const bare = buildSeatIndex({ sections, seats: [{ id: "x", sectionId: "orch", rowLabel: null }, { id: "y", sectionId: "orch", rowLabel: "A" }] });
  assert.deepEqual(selectionTargets(bare, ids("x")), { sectionIds: [], rows: [], seatIds: ["x"] });
});

test("a choice grows to its whole rows", () => {
  assert.deepEqual([...wholeRows(index, ids("orch-A2", "101-101"))].sort(), [...rowIds("orch", "A"), ...rowIds("101", "10")].sort());
});

test("toggling adds what's missing first and only then takes away", () => {
  const row = index.rowByKey.get("orch::A").seats;
  const all = toggleSeats(ids("orch-A1"), row);
  assert.equal(all.size, 4);
  assert.equal(toggleSeats(all, row).size, 0);
});

test("a choice is described by its places", () => {
  assert.equal(describeChoice(index, ids("orch-A1")), "Orchestra A1");
  assert.equal(describeChoice(index, ids("orch-A1", "orch-B1")), "2 seats");
  assert.equal(describeChoice(index, ids(...rowIds("orch", "A"), "orch-B1")), "Orchestra row A and 1 more seat");
  assert.equal(describeChoice(index, ids(...rowIds("orch", "A"), ...rowIds("orch", "B"), ...rowIds("101", "1"))), "Orchestra row A, Orchestra row B and 1 more place");
  assert.equal(describeChoice(index, ids()), "");
});
