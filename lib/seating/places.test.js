import assert from "node:assert/strict";
import { test } from "node:test";

import { findKinds, layoutPlaces, MAX_PLACES, normalizePlaces, PLACE_GROUPS, PLACE_KINDS, placeName } from "./places.js";

const VIEW = { xMin: 0, xMax: 100, yMin: 0, yMax: 100, spanX: 100, spanY: 100 };
const SIZE = { width: 500, height: 500 };
const at = (id, kind, x, y, extra = {}) => ({ id, kind, x, y, label: "", ...extra });

test("every kind has a name of its own and a group that exists", () => {
  const groups = new Set(PLACE_GROUPS.map((g) => g.key));
  assert.equal(new Set(PLACE_KINDS.map((k) => k.kind)).size, PLACE_KINDS.length);
  assert.ok(PLACE_KINDS.every((k) => k.label && groups.has(k.group) && Number.isFinite(k.rank)));
});

test("saved places are cleaned up, and ones nobody knows are dropped", () => {
  const [gate, stage] = normalizePlaces([
    at("a", "gate", "20", 400, { label: "Gate 1" }),
    at("b", "second-stage", 50, 50, { rotation: -90, width: "x" }),
    at("c", "volcano", 1, 1),
    at("", "gate", 1, 1),
    null,
  ]);
  assert.deepEqual(gate, { id: "a", kind: "gate", x: 20, y: 100, label: "Gate 1" });
  assert.deepEqual([stage.width, stage.height, stage.rotation], [22, 10, 270]);
  assert.deepEqual(normalizePlaces(undefined), []);
  assert.equal(normalizePlaces(Array.from({ length: MAX_PLACES + 5 }, (_, i) => at(String(i), "exit", 1, 1))).length, MAX_PLACES);
});

test("a place goes by its own name, or by what it is", () => {
  assert.deepEqual([placeName(at("a", "washroom", 0, 0)), placeName(at("a", "gate", 0, 0, { label: "Gate 6" }))], ["Washrooms", "Gate 6"]);
});

test("searching finds kinds by any word of their name or group", () => {
  assert.deepEqual(findKinds("fire exit").flatMap((g) => g.kinds.map((k) => k.kind)), ["fire-exit"]);
  assert.ok(findKinds("parking").flatMap((g) => g.kinds).length >= 3);
  assert.equal(findKinds("").flatMap((g) => g.kinds).length, PLACE_KINDS.length);
  assert.deepEqual(findKinds("zzz"), []);
});

test("a marker gives way to a more important one until there's room for both", () => {
  const places = [at("snack", "food", 50, 50), at("gate", "gate", 52, 50)];
  assert.deepEqual(layoutPlaces(places, VIEW, SIZE, 1).map((p) => p.place.id), ["gate"]);
  const close = { xMin: 40, xMax: 60, yMin: 40, yMax: 60, spanX: 20, spanY: 20 };
  assert.deepEqual(layoutPlaces(places, close, SIZE, 1).map((p) => p.place.id), ["gate", "snack"]);
});

test("only a name of its own is written, and never over another marker", () => {
  const alone = layoutPlaces([at("a", "gate", 50, 50, { label: "Gate 1" }), at("b", "gate", 20, 20)], VIEW, SIZE, 1);
  assert.deepEqual(alone.map((p) => p.named), [true, false]);
  const crowded = layoutPlaces([at("a", "gate", 50, 50, { label: "Gate 1" }), at("b", "exit", 50, 56)], VIEW, SIZE, 1);
  assert.deepEqual(crowded.map((p) => [p.place.id, p.named]), [["a", false], ["b", false]]);
});

test("what takes up floor keeps its size on the map, and nothing out of view is drawn", () => {
  const stage = at("s", "second-stage", 50, 50, { width: 20, height: 10, rotation: 0 });
  const [drawn] = layoutPlaces([stage], VIEW, SIZE, 1);
  assert.deepEqual([drawn.x, drawn.y, drawn.width, drawn.height], [250, 250, 100, 50]);
  const away = { xMin: 0, xMax: 20, yMin: 0, yMax: 20, spanX: 20, spanY: 20 };
  assert.deepEqual(layoutPlaces([stage, at("g", "gate", 90, 90)], away, SIZE, 1), []);
  assert.deepEqual(layoutPlaces([stage], null, SIZE, 1), []);
});
