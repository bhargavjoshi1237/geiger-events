import { test } from "node:test";
import assert from "node:assert/strict";

import { generateSeats } from "./generate.js";
import { drawnRowSizes, hasCustomLabels, planSectionSeats } from "./reconcile.js";

const ASPECT = "16/10";
const LAYOUT = { rows: 3, seatsPerRow: 4, rowLabels: "alpha", rowLabelStart: "A", numbering: "continental" };
const section = (over = {}) => ({
  kind: "seated", x: 10, y: 10, width: 40, height: 25, rotation: 0, ...over, layout: { ...LAYOUT, ...over.layout },
});
const change = (before, over) => ({ ...before, ...over, layout: { ...before.layout, ...over.layout } });

let ids = 0;
const chair = (slot, over = {}) => ({ ...slot, id: `s${(ids += 1)}`, companionOf: null, active: true, ...over });
const generated = (of) => generateSeats(of, ASPECT).map((slot) => chair(slot));
const at = (seats, row, seat) => seats.find((s) => s.rowLabel === row && s.seatLabel === seat);
const names = (seats) => seats.map((s) => `${s.rowLabel}${s.seatLabel}`);
const rowSizes = (seats) =>
  Object.values(seats.reduce((n, s) => ({ ...n, [`r${s.rowLabel}`]: (n[`r${s.rowLabel}`] || 0) + 1 }), {}));

// Chairs placed the way importManifest does it: each row centred against the widest.
function imported(rows, over = {}) {
  const perRow = Math.max(...rows.map(([, seats]) => seats.length));
  const of = section({ ...over, layout: { ...over.layout, rows: rows.length, seatsPerRow: perRow } });
  const grid = generateSeats(of, ASPECT);
  const seats = rows.flatMap(([rowLabel, labels], r) => {
    const offset = Math.floor((perRow - labels.length) / 2);
    return labels.map((seatLabel, i) => {
      const { x, y } = grid[r * perRow + offset + i];
      return chair({ rowLabel, seatLabel, x, y, kind: "standard" });
    });
  });
  return { of, seats };
}

const shuffled = (list) => [...list].sort((a, b) => ((a.id.length * 7 + a.id.charCodeAt(a.id.length - 1)) % 5) - ((b.id.length * 7 + b.id.charCodeAt(b.id.length - 1)) % 5));
const plan = (seats, before, after) => planSectionSeats(shuffled(seats), before, after, ASPECT);

test("an empty section gets its whole grid", () => {
  const of = section();
  const out = plan([], of, of);
  assert.equal(out.add.length, 12);
  assert.deepEqual([out.update, out.remove], [[], []]);
  assert.deepEqual(names(out.add).slice(0, 5), ["A1", "A2", "A3", "A4", "B1"]);
});

test("moving, resizing, turning and reshaping keep every chair and change only its place", () => {
  const before = section();
  const seats = generated(before);
  Object.assign(at(seats, "A", "1"), { kind: "wheelchair" });
  Object.assign(at(seats, "A", "2"), { kind: "companion", companionOf: at(seats, "A", "1").id });
  Object.assign(at(seats, "C", "4"), { kind: "house", active: false });

  for (const over of [
    { x: 40, y: 50 },
    { width: 60, height: 40 },
    { rotation: 137 },
    { layout: { curve: 40 } },
    { layout: { rake: 60 } },
    { layout: { aisleAfter: [2] } },
  ]) {
    const after = change(before, over);
    const out = plan(seats, before, after);
    assert.deepEqual([out.add, out.remove], [[], []], JSON.stringify(over));
    assert.equal(out.update.length, 12);
    const places = generateSeats(after, ASPECT);
    for (const seat of out.update) {
      const was = seats.find((s) => s.id === seat.id);
      const { x, y } = at(places, seat.rowLabel, seat.seatLabel);
      assert.deepEqual(seat, { ...was, x, y });
    }
  }
});

test("a section that is already turned is still read in the right order", () => {
  for (const rotation of [47, 90, 180, 270]) {
    const before = section({ rotation, layout: { curve: 30, numbering: "odd-even" } });
    const seats = generated(before);
    const out = plan(seats, before, change(before, { x: 30 }));
    assert.deepEqual([out.add.length, out.remove.length], [0, 0]);
    assert.equal(hasCustomLabels(seats, before, ASPECT), false);
  }
});

test("adding rows and seats keeps the chairs already there", () => {
  const before = section();
  const seats = generated(before);
  at(seats, "B", "3").kind = "obstructed";
  const out = plan(seats, before, change(before, { layout: { rows: 4, seatsPerRow: 5 } }));
  assert.equal(out.update.length, 12);
  assert.deepEqual(out.remove, []);
  assert.deepEqual(names(out.add).sort(), ["A5", "B5", "C5", "D1", "D2", "D3", "D4", "D5"]);
  assert.equal(at(out.update, "B", "3").id, at(seats, "B", "3").id);
  assert.equal(at(out.update, "B", "3").kind, "obstructed");
});

test("removing rows and seats names the chairs that go", () => {
  const before = section();
  const seats = generated(before);
  Object.assign(at(seats, "A", "1"), { kind: "companion", companionOf: at(seats, "C", "1").id });
  const out = plan(seats, before, change(before, { layout: { rows: 2, seatsPerRow: 3 } }));
  const gone = seats.filter((s) => out.remove.includes(s.id));
  assert.deepEqual(names(gone).sort(), ["A4", "B4", "C1", "C2", "C3", "C4"]);
  assert.equal(at(out.update, "A", "1").kind, "companion");
  assert.equal(at(out.update, "A", "1").companionOf, null);
});

test("odd/even rows lose and gain their outer seats", () => {
  const before = section({ layout: { rows: 1, seatsPerRow: 6, numbering: "odd-even" } });
  const seats = generated(before);
  const less = plan(seats, before, change(before, { layout: { seatsPerRow: 4 } }));
  assert.deepEqual(names(seats.filter((s) => less.remove.includes(s.id))).sort(), ["A5", "A6"]);
  const more = plan(seats, before, change(before, { layout: { seatsPerRow: 7 } }));
  assert.deepEqual([names(more.add), more.remove], [["A7"], []]);
});

test("changing the scheme relabels a generated section in place", () => {
  const before = section();
  const seats = generated(before);
  at(seats, "B", "2").kind = "wheelchair";

  const rows = plan(seats, before, change(before, { layout: { rowLabelStart: "C" } }));
  assert.deepEqual([rows.add, rows.remove], [[], []]);
  assert.deepEqual([...new Set(rows.update.map((s) => s.rowLabel))], ["C", "D", "E"]);
  assert.equal(at(rows.update, "D", "2").id, at(seats, "B", "2").id);
  assert.equal(at(rows.update, "D", "2").kind, "wheelchair");

  const numeric = plan(seats, before, change(before, { layout: { rowLabels: "numeric" } }));
  assert.equal(at(numeric.update, "2", "2").id, at(seats, "B", "2").id);

  const oddEven = plan(seats, before, change(before, { layout: { numbering: "odd-even" } }));
  assert.equal(at(oddEven.update, "B", "1").id, at(seats, "B", "2").id);
  assert.equal(new Set(names(oddEven.update)).size, 12);
});

const RAGGED = [
  ["AA", ["101", "102", "103"]],
  ["BB", ["101", "102", "103", "104", "105", "106"]],
  ["DD", ["101", "102", "103", "104", "105"]],
];

test("an uneven import keeps its rows and labels when it moves", () => {
  for (const over of [{}, { rotation: 200 }, { layout: { curve: 90 } }]) {
    const { of, seats } = imported(RAGGED, over);
    assert.equal(hasCustomLabels(seats, of, ASPECT), true);
    const after = change(of, { x: 45, y: 40, rotation: 30 });
    const out = plan(seats, of, after);
    assert.deepEqual([out.add, out.remove], [[], []]);
    assert.deepEqual(names(out.update).sort(), names(seats).sort());
    assert.deepEqual([out.layout.rows, out.layout.seatsPerRow], [3, 6]);
    // The short row stays centred: its first chair takes the second place of six.
    const grid = generateSeats(after, ASPECT);
    assert.deepEqual([at(out.update, "AA", "101").x, at(out.update, "AA", "101").y], [grid[1].x, grid[1].y]);
  }
});

test("uneven rows are custom even when their labels look generated", () => {
  const { of, seats } = imported([["A", ["1", "2"]], ["B", ["1", "2", "3", "4"]]]);
  const out = plan(seats, of, change(of, { x: 20 }));
  assert.deepEqual([out.add, out.remove], [[], []]);
  assert.deepEqual(names(out.update).sort(), names(seats).sort());
});

test("a scheme change leaves custom labels alone", () => {
  const { of, seats } = imported(RAGGED);
  const out = plan(seats, of, change(of, { layout: { numbering: "odd-even", rowLabels: "numeric" } }));
  assert.deepEqual(names(out.update).sort(), names(seats).sort());
});

test("an even import numbered right to left is not flipped by a move", () => {
  const { of, seats } = imported([["A", ["4", "3", "2", "1"]], ["B", ["4", "3", "2", "1"]]]);
  assert.equal(hasCustomLabels(seats, of, ASPECT), true);
  const out = plan(seats, of, change(of, { x: 30 }));
  assert.ok(at(out.update, "A", "4").x < at(out.update, "A", "1").x);
  assert.equal(at(out.update, "A", "4").id, at(seats, "A", "4").id);
});

test("custom sections grow and shrink without losing their pattern", () => {
  const { of, seats } = imported(RAGGED);
  const wider = plan(seats, of, change(of, { layout: { seatsPerRow: 8 } }));
  assert.deepEqual(names(wider.add), ["BB107", "BB108"]);
  assert.deepEqual(wider.remove, []);

  const narrower = plan(seats, of, change(of, { layout: { seatsPerRow: 5 } }));
  assert.deepEqual(names(seats.filter((s) => narrower.remove.includes(s.id))), ["BB106"]);

  const deeper = plan(seats, of, change(of, { layout: { rows: 4 } }));
  assert.deepEqual(names(deeper.add), ["101", "102", "103", "104", "105", "106"].map((n) => `DE${n}`));

  // Dropping the widest row narrows the saved layout, so the next move doesn't add chairs.
  const { of: tall, seats: tallSeats } = imported([RAGGED[0], RAGGED[2], RAGGED[1]]);
  const shorter = plan(tallSeats, tall, change(tall, { layout: { rows: 2 } }));
  assert.equal(shorter.layout.seatsPerRow, 5);
  const moved = plan(shorter.update, { ...tall, layout: shorter.layout }, { ...tall, x: 1, layout: shorter.layout });
  assert.deepEqual([moved.add, moved.remove], [[], []]);
});

test("new custom labels never repeat one already in the row", () => {
  const cases = [
    [["12", "10", "8"], "6"],
    [["3", "2", "1"], "4"],
    [["08", "09"], "10"],
    [["A", "B"], "C"],
    [["5", "3", "1", "2", "4", "6"], "8"],
    [["B-1", "B-2"], "B-3"],
  ];
  for (const [labels, next] of cases) {
    const { of, seats } = imported([["Q", labels]]);
    const out = plan(seats, of, change(of, { layout: { seatsPerRow: labels.length + 1 } }));
    assert.deepEqual(out.add.map((s) => s.seatLabel), [next]);
  }
});

test("chairs an old edit left behind go back to their labelled places", () => {
  const before = section();
  const seats = generated(before);
  const turned = section({ rotation: 180, x: 50 });
  const out = plan(seats, turned, turned);
  const grid = generateSeats(turned, ASPECT);
  assert.deepEqual([out.add, out.remove], [[], []]);
  for (const seat of out.update) assert.equal(seat.x, at(grid, seat.rowLabel, seat.seatLabel).x);
});

test("a move never removes chairs, even when the saved counts are out of step", () => {
  const seats = generated(section());
  const short = section({ layout: { rows: 2 } });
  const out = plan(seats, short, change(short, { x: 30 }));
  assert.deepEqual([out.update.length, out.remove, out.layout.rows], [12, [], 3]);

  const tall = section({ layout: { rows: 5 } });
  assert.equal(plan(seats, tall, change(tall, { x: 30 })).add.length, 8);
});

test("a GA zone carries leftover chairs along but never gains or loses any", () => {
  const before = section();
  const seats = generated(before);
  const zone = { ...before, kind: "ga" };
  const out = plan(seats, before, zone);
  assert.deepEqual([out.update.length, out.add, out.remove], [12, [], []]);
  assert.deepEqual(plan([], zone, { ...zone, x: 30 }).add, []);
  assert.equal(plan([], zone, before).add.length, 12);
  assert.deepEqual(rowSizes(out.update), [4, 4, 4]);
});

// What planSectionSeats leaves on the map: the chairs that stay plus the new ones.
const left = (result) => [...result.update, ...result.add.map((seat, i) => ({ ...seat, id: `new${i}` }))];
const sizesOf = (seats, of) => drawnRowSizes(seats, of, ASPECT);

test("giving rows their own sizes keeps every chair that still has a place", () => {
  for (const numbering of ["continental", "odd-even"]) {
    const before = section({ layout: { numbering } });
    const seats = generated(before);
    const after = change(before, { layout: { rowCounts: [2, 4, 6] } });
    const result = plan(seats, before, after);
    assert.deepEqual(sizesOf(left(result), after), [2, 4, 6], numbering);
    assert.deepEqual(result.layout.rowCounts, [2, 4, 6]);
    // A chair that stays is still called what it was.
    for (const seat of result.update) {
      const was = seats.find((s) => s.id === seat.id);
      assert.equal(`${was.rowLabel}${was.seatLabel}`, `${seat.rowLabel}${seat.seatLabel}`);
    }
    assert.equal(result.update.length, 2 + 4 + 4);
    assert.deepEqual(result.remove.length, 2);
    assert.equal(hasCustomLabels(left(result), { ...after, layout: result.layout }, ASPECT), false);
  }
});

test("an uneven section moves, turns and is renumbered with every chair still there", () => {
  const before = section({ layout: { seatsPerRow: 6, rowCounts: [2, 5, 6] } });
  const seats = generated(before);
  for (const over of [{ x: 30, y: 40 }, { rotation: 75 }, { width: 70, layout: { curve: 40, aisleAfter: [3] } }]) {
    const result = plan(seats, before, change(before, over));
    assert.deepEqual([result.add, result.remove], [[], []]);
    assert.deepEqual(names(result.update).sort(), names(seats).sort());
    assert.deepEqual(result.layout.rowCounts, [2, 5, 6]);
  }
  const numbered = plan(seats, before, change(before, { layout: { rowLabels: "numeric", rowLabelStart: "1" } }));
  assert.equal(numbered.update.length, 13);
  assert.equal(numbered.update.find((s) => s.id === at(seats, "C", "6").id).rowLabel, "3");
});

test("an uneven section gains and loses rows at the back", () => {
  const before = section({ layout: { seatsPerRow: 6, rowCounts: [2, 5, 6] } });
  const seats = generated(before);
  const more = plan(seats, before, change(before, { layout: { rows: 4 } }));
  assert.deepEqual([more.remove, more.add.length, more.layout.rowCounts], [[], 6, [2, 5, 6, 6]]);
  const fewer = plan(seats, before, change(before, { layout: { rows: 2 } }));
  assert.deepEqual([fewer.add, fewer.remove.length, fewer.layout.rowCounts], [[], 6, [2, 5]]);
});

test("the same number in every row makes a section even again", () => {
  const before = section({ layout: { seatsPerRow: 6, rowCounts: [2, 5, 6] } });
  const seats = generated(before);
  const result = plan(seats, before, change(before, { layout: { rowCounts: [6, 6, 6] } }));
  assert.deepEqual([result.remove, result.add.length], [[], 5]);
  assert.equal("rowCounts" in result.layout, false);
  assert.equal(result.layout.seatsPerRow, 6);
});

test("rows of an import can be resized one at a time without touching the others", () => {
  const { of, seats } = imported([["AA", ["11", "12", "13"]], ["BB", ["9", "10", "11", "12", "13"]], ["CC", ["1", "2"]]]);
  assert.deepEqual(sizesOf(seats, of), [3, 5, 2]);
  const result = plan(seats, of, change(of, { layout: { rowCounts: [3, 4, 4] } }));
  assert.deepEqual(names(result.update).sort(), ["AA11", "AA12", "AA13", "BB10", "BB11", "BB12", "BB9", "CC1", "CC2"].sort());
  assert.deepEqual(names(result.add), ["CC3", "CC4"]);
  assert.deepEqual(result.remove, [at(seats, "BB", "13").id]);
  assert.equal("rowCounts" in result.layout, false);
  // Moving it afterwards changes nothing but the places.
  const moved = { ...of, layout: result.layout };
  const again = plan(left(result), moved, change(moved, { x: 50 }));
  assert.deepEqual([again.add, again.remove, sizesOf(left(again), change(moved, { x: 50 }))], [[], [], [3, 4, 4]]);
});

test("a section that lost one chair keeps the rest where they are named", () => {
  const before = section({ layout: { seatsPerRow: 6, rowCounts: [2, 5, 6] } });
  const seats = generated(before).filter((s) => `${s.rowLabel}${s.seatLabel}` !== "B3");
  const result = plan(seats, before, change(before, { x: 30 }));
  assert.deepEqual([result.add, result.remove], [[], []]);
  assert.deepEqual(names(result.update).sort(), names(seats).sort());
});
