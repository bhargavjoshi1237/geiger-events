import { test } from "node:test";
import assert from "node:assert/strict";

import { generateSeats, sectionSeatCount } from "./generate.js";
import { isInside } from "./geometry.js";
import { sectionOutlines, venuePicture } from "./outline.js";
import { planSectionSeats } from "./reconcile.js";
import { isTraced, nameSpot, tracedOutline } from "./traced.js";

// A block narrower at the front than at the back, bent in the middle, with a walkway through its back rows.
const PLAN = {
  shape: [[0.2, 0], [0.8, 0], [1, 0.8], [0.5, 1], [0, 0.8]],
  front: [[0.2, 0], [0.8, 0]],
  back: [[0, 0.8], [0.5, 1], [1, 0.8]],
  cuts: [[[0.4, 0.5], [0.6, 0.5], [0.6, 0.8], [0.4, 0.8]]],
  pitch: 0.04,
  label: [0.5, 0.4],
  seats: 0,
};
const section = (over = {}) => ({
  id: "s1", kind: "seated", name: "115", x: 20, y: 30, width: 30, height: 25, rotation: 0,
  layout: { rows: 8, rowLabels: "numeric", rowLabelStart: "1", plan: PLAN }, ...over,
});
const ASPECT = "16/10";
const units = (seat) => [seat.x * 1.6, seat.y];
const byRow = (seats) => Object.values(Object.groupBy(seats, (seat) => seat.rowLabel));

test("chairs stay inside the shape and out of the walkways, however the section is turned", () => {
  for (const rotation of [0, 35, 180, 271.5]) {
    const block = section({ rotation });
    const seats = generateSeats(block, ASPECT);
    const outline = tracedOutline(block, ASPECT);
    assert.ok(seats.length > 80);
    assert.ok(seats.every((seat) => isInside(units(seat), outline)));
    const cut = { ...block, layout: { ...block.layout, plan: { ...PLAN, shape: PLAN.cuts[0] } } };
    assert.ok(!seats.some((seat) => isInside(units(seat), tracedOutline(cut, ASPECT))));
    assert.equal(seats.length, generateSeats(section(), ASPECT).length);
  }
});

test("rows run front to back, grow with the block and number from 1", () => {
  const rows = byRow(generateSeats(section(), ASPECT));
  assert.deepEqual(rows.map((row) => row[0].rowLabel), ["1", "2", "3", "4", "5", "6", "7", "8"]);
  assert.ok(rows[2].length > rows[0].length);
  assert.deepEqual(rows[0].map((seat) => seat.seatLabel), rows[0].map((_, i) => String(i + 1)));
  // Beside the walkway a row has a hole in it, not a shift.
  const gaps = rows[5].slice(1).map((seat, i) => seat.x - rows[5][i].x);
  assert.ok(Math.max(...gaps) > Math.min(...gaps) * 3);
});

test("rows take the bend of the back edge a little more the further back they are", () => {
  const bend = (row) => Math.max(...row.map((seat) => seat.y)) - Math.min(...row.map((seat) => seat.y));
  const rows = byRow(generateSeats({ ...section(), layout: { ...section().layout, plan: { ...PLAN, cuts: [] } } }, ASPECT));
  assert.ok(bend(rows[0]) < bend(rows[3]) && bend(rows[3]) < bend(rows[7]));
});

test("rows the plan shows exactly are used as they are", () => {
  const lines = [[0.3, 0.2, 4], [0.26, 0.5, 6]];
  const seats = generateSeats(section({ layout: { ...section().layout, plan: { shape: PLAN.shape, pitch: 0.05, lines, seats: 10 } } }), ASPECT);
  assert.deepEqual(byRow(seats).map((row) => row.length), [4, 6]);
  assert.deepEqual([seats[0].x, seats[0].y], [29, 35]);
  assert.deepEqual([seats[1].x, seats[4].x, seats[4].y], [30.5, 27.8, 42.5]);
});

test("moving, turning or resizing a traced section takes every chair along", () => {
  const before = section();
  const seats = generateSeats(before, ASPECT).map((seat, i) => ({ ...seat, id: `c${i}` }));
  const after = section({ x: 40, y: 10, width: 45, height: 37.5, rotation: 90 });
  const plan = planSectionSeats(seats, before, after, ASPECT);
  assert.deepEqual([plan.update.length, plan.add.length, plan.remove.length], [seats.length, 0, 0]);
  assert.deepEqual(plan.layout, before.layout);
  assert.deepEqual(plan.update.map((seat) => [seat.id, seat.rowLabel, seat.seatLabel]), seats.map((seat) => [seat.id, seat.rowLabel, seat.seatLabel]));
  const outline = tracedOutline(after, ASPECT);
  assert.ok(plan.update.every((seat) => isInside(units(seat), outline)));
});

test("its real shape is drawn beside plain sections, and its count is the plan's own", () => {
  const plain = { id: "p", x: 0, y: 0, width: 10, height: 10, rotation: 0, layout: { rows: 2, seatsPerRow: 5 } };
  const traced = section({ layout: { ...section().layout, plan: { ...PLAN, seats: 91 } } });
  const outlines = sectionOutlines([plain, traced], ASPECT);
  assert.equal(outlines.get("p").length, 4);
  assert.deepEqual(outlines.get("s1"), tracedOutline(traced, ASPECT));
  assert.deepEqual([isTraced(plain), isTraced(traced)], [false, true]);
  assert.deepEqual([sectionSeatCount(plain), sectionSeatCount(traced)], [10, 91]);
  assert.deepEqual(nameSpot(plain, ASPECT), [8, 5]);
});

test("the small picture frames the building, and has a shape and a middle for each section", () => {
  const decor = { areas: [{ tone: "hall", shape: [[0, 0], [100, 0], [100, 100], [0, 100]] }, { tone: "walkway", shape: [[1, 1], [2, 1], [2, 2]] }] };
  const picture = venuePicture({ sections: [section()], field: { shape: "ring", label: "Octagon", x: 45, y: 45, width: 10, height: 16 }, decor, aspect: ASPECT });
  assert.equal(picture.box, "0.0 0.0 160.0 100.0");
  assert.equal(picture.stage.split("L").length, 8);
  assert.ok(picture.pathById.get("s1").startsWith("M"));
  assert.deepEqual(picture.spotById.get("s1").map(Math.round), [56, 40]);
  assert.equal(venuePicture({}).box, "0 0 100 100");
});

test("the height chosen for a section is saved, on a traced one too", () => {
  const plain = { ...section(), layout: { rows: 2, seatsPerRow: 3, rowLabels: "alpha", rowLabelStart: "A" } };
  for (const before of [section(), plain]) {
    const seats = generateSeats(before, ASPECT).map((seat, i) => ({ ...seat, id: `c${i}` }));
    const after = { ...before, layout: { ...before.layout, level: 2 } };
    const plan = planSectionSeats(seats, before, after, ASPECT);
    assert.equal(plan.layout.level, 2);
    assert.deepEqual([plan.add.length, plan.remove.length, plan.update.length], [0, 0, seats.length]);
  }
});
