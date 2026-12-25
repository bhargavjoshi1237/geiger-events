import { test } from "node:test";
import assert from "node:assert/strict";

import { generateBowl } from "./bowl.js";
import { generateSeats } from "./generate.js";
import { isInside } from "./geometry.js";
import { boundsOf, fitsUpright, roundCorners, rowEnds, sectionOutlines, stageOf } from "./outline.js";

const ASPECT = "16/10";
const AR = 1.6;
const GAP = 0.55;

const withIds = (drafts) => drafts.map((draft, i) => ({ ...draft, id: `s${i}` }));
const bowl = (options) => withIds(generateBowl({ aspect: ASPECT, tiers: 2, rows: 6, seatsPerRow: 8, ...options }));
const plain = (section) => {
  const [x, y, w, h] = [section.x * AR, section.y, section.width * AR, section.height];
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
};
const near = (a, b, tol = 1e-6) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;

test("every chair stays inside its section's shape, whatever the venue", () => {
  for (const shape of ["oval", "rect", "horseshoe", "rounds"]) {
    const sections = bowl({ shape });
    const outlines = sectionOutlines(sections, ASPECT, { gap: GAP });
    for (const section of sections) {
      const outside = generateSeats(section, ASPECT).filter((seat) => !isInside([seat.x * AR, seat.y], outlines.get(section.id)));
      assert.equal(outside.length, 0, `${shape} ${section.name} leaves chairs outside its shape`);
    }
  }
});

test("blocks never grow over one another", () => {
  for (const shape of ["oval", "rect", "horseshoe"]) {
    const sections = bowl({ shape });
    const outlines = [...sectionOutlines(sections, ASPECT, { gap: GAP }).values()];
    outlines.forEach((points, i) => {
      // Just inside each corner, so blocks that only touch don't count.
      const middle = [0, 1].map((k) => points.reduce((sum, p) => sum + p[k], 0) / points.length);
      for (const corner of points) {
        const probe = corner.map((n, k) => n + (middle[k] - n) * 0.02);
        const over = outlines.findIndex((other, j) => j !== i && isInside(probe, other));
        assert.equal(over, -1, `${shape} ${sections[i].name} covers ${sections[over]?.name}`);
      }
    });
  }
});

test("blocks round a bowl meet at one even aisle", () => {
  const sections = bowl({ shape: "oval", tiers: 1 });
  const outlines = [...sectionOutlines(sections, ASPECT, { gap: GAP }).values()];
  outlines.forEach((points, i) => {
    const next = outlines[(i + 1) % outlines.length];
    const apart = points.flatMap((p) => next.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])));
    // The aisle has two ends, front and back, and both are as wide as each other.
    assert.equal(apart.filter((n) => Math.abs(n - GAP) < 1e-6).length, 2, `${sections[i].name} doesn't meet the next block`);
  });
});

test("tables and straight rows of blocks keep their own shape", () => {
  const tables = bowl({ shape: "rounds" });
  const outlines = sectionOutlines(tables, ASPECT);
  for (const table of tables) assert.ok(outlines.get(table.id).every((p, i) => near(p, plain(table)[i], 0.02)));

  const row = [10, 32, 54].map((x, i) => ({ id: `b${i}`, x, y: 40, width: 20, height: 20, rotation: 0 }));
  const straight = sectionOutlines(row, ASPECT);
  for (const block of row) assert.ok(straight.get(block.id).every((p, i) => near(p, plain(block)[i])));
});

test("rounding keeps a shape inside its own corners", () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const round = roundCorners(square, 2);
  assert.ok(round.every(([x, y]) => x >= 0 && x <= 10 && y >= 0 && y <= 10));
  assert.ok(!round.some((p) => near(p, [0, 0])));
  assert.equal(roundCorners(square, 0), square);
  // A radius bigger than the shape stops at the middle of each side.
  assert.ok(roundCorners(square, 50).every((p) => p.every(Number.isFinite)));
});

test("an upright label needs room both ways once its box is turned", () => {
  const box = { width: 40, height: 16 };
  assert.ok(fitsUpright({ ...box, rotation: 0 }, 30, 12));
  assert.ok(fitsUpright({ ...box, rotation: 180 }, 30, 12));
  assert.ok(!fitsUpright({ ...box, rotation: 90 }, 30, 12));
  assert.ok(fitsUpright({ ...box, rotation: 90 }, 12, 30));
});

test("a row's ends know the way out, how far the edge is and how much floor is past it", () => {
  // Turned a quarter, so the row runs down the page: the section spans 25-35 across and -5 to 35 down.
  const section = { id: "a", x: 10, y: 10, width: 40, height: 10, rotation: 90 };
  const below = { id: "b", x: 25, y: 41, width: 10, height: 10, rotation: 0 };
  const seats = [30, 10, 20].map((y, i) => ({ id: `s${i}`, sectionId: "a", rowLabel: "C", x: 30, y }));
  const [first, last] = rowEnds(seats, [section, below], sectionOutlines([section, below], 1), 1);
  assert.deepEqual([first.label, first.x, first.y, last.label, last.x, last.y], ["C", 30, 10, "C", 30, 30]);
  assert.ok(near(first.way, [0, -1]) && near(last.way, [0, 1]));
  assert.ok(near([first.edge, last.edge], [15, 5]));
  assert.equal(first.clear, Infinity);
  assert.ok(near([last.clear, 0], [6, 0]));
  assert.deepEqual(rowEnds([{ ...seats[0], sectionId: "gone" }], [section]), []);
});

test("a cage keeps clear floor between its platform and the front row", () => {
  const field = { shape: "ring", label: "Octagon", x: 40, y: 40, width: 20, height: 20 };
  const row = (y) => ({ id: `r${y}`, x: 30, y, width: 40, height: 5, rotation: 0 });
  const gapTo = (front) => {
    const { points, platform } = stageOf(field, sectionOutlines([row(front)], 1), 1);
    return { cage: boundsOf([points]).height, gap: front - (boundsOf([platform]).top + boundsOf([platform]).height) };
  };
  // Plenty of room: the size it was saved with. The front row right up against it: smaller, and still clear.
  assert.equal(gapTo(80).cage, 20);
  const tight = gapTo(61);
  assert.ok(tight.cage < 20 && tight.gap > tight.cage * 0.14);
  assert.equal(stageOf({ ...field, shape: "stage" }, new Map(), 1).platform, null);
  assert.equal(stageOf({ ...field, shape: "none" }, new Map(), 1), null);
});
