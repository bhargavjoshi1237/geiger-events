import { test } from "node:test";
import assert from "node:assert/strict";

import { generateSeats } from "../../../../lib/seating/generate.js";
import { planSectionSeats } from "../../../../lib/seating/reconcile.js";
import { evenRows, isUneven, parseAisles, sectionRows, withRow } from "./seat_map_rows.js";

const ASPECT = "16/10";
const section = (layout, over = {}) => ({
  id: "s", x: 10, y: 10, width: 40, height: 25, rotation: 0, kind: "seated",
  layout: { rows: 3, seatsPerRow: 4, rowLabels: "alpha", rowLabelStart: "A", numbering: "continental", curve: 0, rake: 0, aisleAfter: [], ...layout },
  ...over,
});
const seated = (of) => generateSeats(of, ASPECT).map((seat, i) => ({ ...seat, id: `s${i}` }));
const read = (rows) => rows.map((row) => `${row.label}${row.count}`);

// The panel's boxes, then what saving them leaves, as the data layer does it.
function save(of, seats, patch) {
  const after = { ...of, layout: { ...of.layout, ...patch } };
  const plan = planSectionSeats(seats, of, after, ASPECT);
  return { of: { ...after, layout: plan.layout }, seats: [...plan.update, ...plan.add.map((seat, i) => ({ ...seat, id: `n${i}` }))] };
}

test("one row's box changes only that row", () => {
  const of = section();
  const rows = sectionRows(of, of, seated(of), ASPECT);
  assert.deepEqual(read(rows), ["A4", "B4", "C4"]);
  assert.equal(isUneven(rows), false);
  const saved = save(of, seated(of), { rowCounts: withRow(rows, 0, "2") });
  const next = sectionRows(saved.of, saved.of, saved.seats, ASPECT);
  assert.deepEqual(read(next), ["A2", "B4", "C4"]);
  assert.equal(isUneven(next), true);
});

test("turning uneven rows off fills every row to the widest", () => {
  const of = section({ rowCounts: [2, 4, 6], seatsPerRow: 6 });
  const rows = sectionRows(of, of, seated(of), ASPECT);
  assert.deepEqual(evenRows(rows), [6, 6, 6]);
  const saved = save(of, seated(of), { rowCounts: evenRows(rows) });
  assert.equal("rowCounts" in saved.of.layout, false);
  assert.deepEqual(read(sectionRows(saved.of, saved.of, saved.seats, ASPECT)), ["A6", "B6", "C6"]);
});

test("adding a row keeps the sizes of the others", () => {
  const of = section({ rowCounts: [2, 4, 6], seatsPerRow: 6 });
  const saved = save(of, seated(of), { rows: 4 });
  assert.deepEqual(read(sectionRows(saved.of, saved.of, saved.seats, ASPECT)), ["A2", "B4", "C6", "D6"]);
});

test("while a change is on its way the boxes show what was asked for", () => {
  const of = section();
  const asked = { ...of, layout: { ...of.layout, rows: 4, rowCounts: [2, 4, 4] } };
  assert.deepEqual(read(sectionRows(asked, of, seated(of), ASPECT)), ["A2", "B4", "C4", "D4"]);
});

test("an imported section's rows keep their own labels, front to back", () => {
  const of = section({ rows: 2, seatsPerRow: 5 });
  const grid = generateSeats(of, ASPECT);
  const row = (label, names, from) => names.map((name, i) => ({ id: `${label}${name}`, rowLabel: label, seatLabel: name, kind: "standard", x: grid[from + i].x, y: grid[from + i].y }));
  const seats = [...row("AA", ["1", "2", "3", "4", "5"], 5), ...row("BB", ["11", "12", "13"], 1)];
  const rows = sectionRows(of, of, seats, ASPECT);
  assert.deepEqual(read(rows), ["BB3", "AA5"]);
  const saved = save(of, seats, { rowCounts: withRow(rows, 0, "4") });
  assert.deepEqual(read(sectionRows(saved.of, saved.of, saved.seats, ASPECT)), ["BB4", "AA5"]);
});

test("a row box that is empty, zero or unchanged saves nothing", () => {
  const rows = [{ label: "A", count: 4 }, { label: "B", count: 4 }];
  for (const text of ["", "0", "-3", "abc", "4"]) assert.equal(withRow(rows, 0, text), null, text);
  assert.deepEqual(withRow(rows, 1, "7.9"), [4, 7]);
});

test("aisles read with commas, spaces and a comma still being typed", () => {
  assert.deepEqual(parseAisles("4, 8"), [4, 8]);
  assert.deepEqual(parseAisles("4,"), [4]);
  assert.deepEqual(parseAisles(" 4 8 ,, x -2 0"), [4, 8]);
  assert.deepEqual(parseAisles(""), []);
});
