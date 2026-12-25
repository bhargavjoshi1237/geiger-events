import assert from "node:assert/strict";
import { test } from "node:test";

import { generateSeats } from "./generate.js";
import { isInside } from "./geometry.js";
import { buildSeatView, eyesAt, focusChoices } from "./seat_view.js";

const ASPECT = "1/1";
const FIELD = { shape: "ring", label: "Octagon", x: 45, y: 45, width: 10, height: 10 };
const block = (name, over = {}) => ({ id: name, kind: "seated", name, x: 40, y: 60, width: 20, height: 8, rotation: 0, layout: { rows: 5, seatsPerRow: 10 }, ...over });
const seated = (sections) => sections.flatMap((s) => (s.kind === "ga" ? [] : generateSeats(s, ASPECT).map((c) => ({ ...c, id: `${s.id}-${c.rowLabel}-${c.seatLabel}`, sectionId: s.id }))));
const build = (sections, extra = {}) => buildSeatView({ sections, seats: seated(sections), field: FIELD, aspect: ASPECT, ...extra });
const heightsIn = (view, id) => view.chairs.ids.flatMap((seat, i) => (seat.startsWith(`${id}-`) ? [view.chairs.position[i * 3 + 1]] : []));

const ARENA = [
  block("101"),
  block("102", { x: 40, y: 32, rotation: 180 }),
  block("301", { y: 72 }),
  block("302", { x: 40, y: 20, rotation: 180 }),
  block("Floor 1", { y: 56, height: 3, layout: { rows: 2, seatsPerRow: 10 } }),
];

test("seats look at the middle of the map, or at a stage or screen put on it", () => {
  const places = [{ id: "a", kind: "second-stage", x: 50, y: 10, label: "B stage" }, { id: "b", kind: "gate", x: 5, y: 5, label: "" }];
  assert.deepEqual(focusChoices({ field: FIELD, places }), [{ id: "field", label: "Octagon" }, { id: "a", label: "B stage" }]);
  assert.deepEqual(focusChoices({ field: { shape: "none" } }), []);
  assert.deepEqual(focusChoices(), []);
});

test("an arena's tiers stand one above the other, and its floor is flat", () => {
  const view = build(ARENA);
  assert.deepEqual(new Set(heightsIn(view, "Floor 1")), new Set([0]));
  assert.ok(Math.min(...heightsIn(view, "101")) > 0);
  assert.ok(Math.min(...heightsIn(view, "301")) > Math.max(...heightsIn(view, "101")));
  assert.equal(view.highest.toFixed(3), Math.max(...heightsIn(view, "301")).toFixed(3));
});

test("each row stands higher than the one in front of it", () => {
  const view = build([block("Stalls")]);
  const steps = [...new Set(heightsIn(view, "Stalls"))];
  assert.equal(steps.length, 5);
  assert.deepEqual(steps, [...steps].sort((a, b) => a - b));
});

test("a height the organiser set is used instead of the one worked out", () => {
  const view = build(ARENA.map((s) => (s.name === "101" ? { ...s, layout: { ...s.layout, level: 0 } } : s)));
  assert.deepEqual(new Set(heightsIn(view, "101")), new Set([0]));
});

test("chairs come out at their real spacing, facing what they look at", () => {
  const view = build([block("101")]);
  const [a, b] = [0, 1].map((i) => [view.chairs.position[i * 3], view.chairs.position[i * 3 + 2]]);
  const apart = Math.hypot(a[0] - b[0], a[1] - b[1]);
  assert.ok(apart > 0.45 && apart < 1.2, `${apart} m`);
  // It's below the ring on the map, so it's in front of it in the room and its back points further away.
  assert.ok(a[1] > 0);
  assert.ok(Math.abs(view.chairs.turn[0]) < 1e-6);
});

test("eyes are above the seat, and a seat that isn't there has none", () => {
  const view = build([block("101")]);
  const id = view.chairs.ids[0];
  assert.ok(Math.abs(eyesAt(view, id)[1] - view.chairs.position[1] - 1.2) < 1e-6);
  assert.equal(eyesAt(view, "nobody"), null);
  assert.equal(eyesAt(null, id), null);
});

test("a stage put on the map becomes the middle of the room, turned to its audience", () => {
  const places = [{ id: "s", kind: "second-stage", x: 50, y: 40, label: "", width: 20, height: 8, rotation: 0 }];
  const view = build([block("101")], { places, focus: "s" });
  assert.equal(view.label, "Stage");
  assert.deepEqual(view.origin, [50, 40]);
  assert.equal(view.things.find((thing) => thing.id === "s").side, 0);
  assert.equal(view.things.find((thing) => thing.id === "field").side, null);
  // One that's been deleted since falls back to the middle of the map.
  assert.equal(build([block("101")], { focus: "s" }).label, "Octagon");
});

test("a screen off to the side of the seats is inside the room, not behind its wall", () => {
  const view = build([block("101")], { places: [{ id: "s", kind: "screen", x: 5, y: 10, label: "", width: 14, height: 2, rotation: 30 }], focus: "s" });
  assert.ok(view.things.every((thing) => isInside(thing.at, view.walls)));
});

test("people in a standing zone stay inside it", () => {
  const view = build([block("101"), block("Pit", { kind: "ga", y: 80, height: 10 })]);
  assert.ok(view.standing.length > 20 && view.standing.length <= 3100);
  assert.ok(view.standing.every(([, z]) => z > 0));
});

test("there's no view without seats, or without anything to look at", () => {
  assert.equal(build([block("Pit", { kind: "ga" })]), null);
  assert.equal(build([block("101")], { field: null }), null);
});
