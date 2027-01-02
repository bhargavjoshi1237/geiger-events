import { test } from "node:test";
import assert from "node:assert/strict";

import { boxBetween, boxInWindow, changesNothing, moveTogether, picksChairs, resize, sharedValue, toggle, touches, turnTogether, union } from "./seat_map_picks.js";

const AR = 2;
const at = (id, x, y, over = {}) => ({ id, x, y, width: 20, height: 10, rotation: 0, kind: "seated", ...over });
const places = (patches) => patches.map(({ patch }) => [patch.x, patch.y]);

test("a drawn box works in every direction", () => {
  assert.deepEqual(boxBetween({ x: 30, y: 5 }, { x: 10, y: 25 }), { x: 10, y: 5, width: 20, height: 20 });
});

test("a box chooses what it touches, and a turned section by the space it really covers", () => {
  const box = { x: 0, y: 0, width: 12, height: 12 };
  assert.equal(touches(at("a", 10, 10), box, AR), true);
  assert.equal(touches(at("b", 13, 10), box, AR), false);
  // Turned a quarter, 20 by 10 percent on a floor twice as wide as it's tall is 40 units tall and 10 wide.
  const turned = at("c", 40, 40, { rotation: 90 });
  assert.equal(touches(turned, { x: 41, y: 44, width: 2, height: 2 }, AR), false);
  assert.equal(touches(turned, { x: 49, y: 28, width: 2, height: 2 }, AR), true);
  // The corner of its bounding box is empty floor.
  const slanted = at("d", 40, 40, { rotation: 45 });
  assert.equal(touches(slanted, { x: 42, y: 57, width: 1, height: 1 }, AR), false);
  assert.equal(touches(slanted, { x: 49, y: 44, width: 1, height: 1 }, AR), true);
});

test("sections move together and stop when the first one reaches the edge", () => {
  const group = [at("a", 10, 10), at("b", 60, 30)];
  assert.deepEqual(places(moveTogether(group, 5, 5, AR)), [[15, 15], [65, 35]]);
  assert.deepEqual(places(moveTogether(group, 50, 0, AR)), [[30, 10], [80, 30]]);
  assert.deepEqual(places(moveTogether(group, -50, -50, AR)), [[0, 0], [50, 20]]);
});

test("a turned section stops where its turned shape meets the edge", () => {
  // It covers 5 percent across and 40 down, centred on 50, 45.
  const [{ patch }] = moveTogether([at("c", 40, 40, { rotation: 90 })], -90, 90, AR);
  assert.deepEqual([patch.x, patch.y], [-7.5, 75]);
});

test("a section already over the edge doesn't jump, and can come back", () => {
  const out = [at("a", 95, 10)];
  assert.deepEqual(places(moveTogether(out, 3, 0, AR)), [[95, 10]]);
  assert.deepEqual(places(moveTogether(out, -5, 0, AR)), [[90, 10]]);
  const wide = [at("w", -10, 10, { width: 120 })];
  assert.deepEqual(places(moveTogether(wide, 4, 0, AR)), [[-6, 10]]);
});

test("a section can't be made smaller than it can be grabbed, or bigger than the floor", () => {
  assert.deepEqual(resize(at("a", 0, 0), -50, 500), [{ id: "a", patch: { width: 4, height: 100 } }]);
});

test("a box over the chosen section chooses its chairs", () => {
  const one = at("a", 10, 10);
  const ask = (over) => picksChairs({ one, from: { x: 15, y: 15 }, touched: ["a"], chairsShown: false, ar: AR, ...over });
  assert.equal(ask({}), true);
  assert.equal(ask({ from: { x: 1, y: 1 } }), true);
  // With other sections in it, the box is for chairs only when it began among chairs that can be seen.
  assert.equal(ask({ touched: ["a", "b"] }), false);
  assert.equal(ask({ touched: ["a", "b"], chairsShown: true }), true);
  assert.equal(ask({ touched: ["a", "b"], chairsShown: true, from: { x: 1, y: 1 } }), false);
  assert.equal(ask({ touched: [] , from: { x: 1, y: 1 } }), false);
  assert.equal(ask({ one: at("a", 10, 10, { kind: "ga" }) }), false);
  assert.equal(ask({ one: null }), false);
});

test("choices add, take away and never repeat", () => {
  assert.deepEqual(toggle(["a", "b"], "a"), ["b"]);
  assert.deepEqual(toggle(["a"], "b"), ["a", "b"]);
  assert.deepEqual(union(["a", "b"], ["b", "c"]), ["a", "b", "c"]);
});

test("a drag back to where it began changes nothing", () => {
  const sections = [at("a", 10, 10)];
  assert.equal(changesNothing(sections, moveTogether(sections, 0, 0, AR)), true);
  assert.equal(changesNothing(sections, moveTogether(sections, 1, 0, AR)), false);
});

test("a shared value is null when they differ", () => {
  assert.equal(sharedValue([{ note: "x" }, { note: "x" }], "note"), "x");
  assert.equal(sharedValue([{ note: "" }, { note: "" }], "note"), "");
  assert.equal(sharedValue([{ note: "x" }, { note: "" }], "note"), null);
  assert.equal(sharedValue([], "note"), null);
});

test("a box sits on its section at any zoom", () => {
  const view = { xMin: 20, yMin: 10, spanX: 100, spanY: 50 };
  assert.deepEqual(boxInWindow(at("a", 20, 20), view, AR), { left: 20, top: 20, width: 40, height: 20 });
  assert.equal(boxInWindow(at("a", 20, 20), null, AR), null);
});

test("sections turn together around the middle of the group", () => {
  // Two blocks side by side, turned a quarter, end up one above the other and facing right.
  const group = [at("a", 20, 45), at("b", 60, 45)];
  const turned = turnTogether(group, 90, 1);
  assert.deepEqual(turned.map(({ id, patch }) => [id, patch.x, patch.y, patch.rotation]), [["a", 40, 25, 90], ["b", 40, 65, 90]]);
  // Turning them back returns every block to its place.
  const there = group.map((s, i) => ({ ...s, ...turned[i].patch }));
  assert.deepEqual(turnTogether(there, -90, 1).map(({ patch }) => patch), group.map(({ x, y, rotation }) => ({ x, y, rotation })));
});

test("turning keeps its shape on a wide floor, and never turns past 360", () => {
  // 20% across a floor twice as wide as it's tall is 40 units, the same as 40% down.
  const [a, b] = turnTogether([at("a", 30, 45), at("b", 50, 45)], 90, AR).map((p) => p.patch);
  assert.deepEqual([a.x, b.x, b.y - a.y], [40, 40, 40]);
  assert.equal(turnTogether([at("a", 40, 40, { rotation: 350 })], 20, AR)[0].patch.rotation, 10);
  assert.equal(turnTogether([at("a", 40, 40, { rotation: 10 })], -20, AR)[0].patch.rotation, 350);
});

test("a group turned over the edge is pushed back onto the floor", () => {
  const group = [at("a", 0, 0), at("b", 60, 0)];
  const [a, b] = turnTogether(group, 90, 1).map((p) => p.patch);
  // Both blocks stand 20 tall and 10 wide after the turn, so the first one starts at the top edge.
  assert.equal(a.y, 5);
  assert.equal(b.y - a.y, 60);
});
