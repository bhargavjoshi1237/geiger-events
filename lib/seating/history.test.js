import { test } from "node:test";
import assert from "node:assert/strict";

import { EMPTY_HISTORY, applySide, finishStep, planStep, remember, snapshot } from "./history.js";

const sec = (id, over = {}) => ({ id, name: id, x: 0, sortOrder: 0, ...over });
const chair = (id, sectionId) => ({ id, sectionId });
const side = (sections, seats = []) => ({ sections, seats });
const step = (before, after, over = {}) => ({ label: "Edit", before, after, ...over });

test("a snapshot takes only the sections asked for, with their chairs", () => {
  const got = snapshot(["a"], [sec("a"), sec("b")], [chair("1", "a"), chair("2", "b")]);
  assert.deepEqual(got, side([sec("a")], [chair("1", "a")]));
});

test("undo writes the before side, redo the after side", () => {
  const moved = step(side([sec("a")]), side([sec("a", { x: 9 })]));
  let history = remember(EMPTY_HISTORY, moved);
  assert.equal(planStep(history, "redo"), null);
  assert.deepEqual(planStep(history, "undo").to.sections[0].x, 0);
  history = finishStep(history, "undo");
  assert.equal(planStep(history, "undo"), null);
  assert.deepEqual(planStep(history, "redo").to.sections[0].x, 9);
  history = finishStep(history, "redo");
  assert.equal(history.past.length, 1);
});

test("undoing an added section removes it; undoing a delete brings it back with its paint", () => {
  const added = remember(EMPTY_HISTORY, step(side([]), side([sec("a")], [chair("1", "a")])));
  assert.deepEqual(planStep(added, "undo").remove, ["a"]);
  const paint = [{ level_id: "gold" }];
  const deleted = remember(EMPTY_HISTORY, step(side([sec("a")]), side([]), { paint }));
  const plan = planStep(deleted, "undo");
  assert.deepEqual([plan.remove, plan.step.paint], [[], paint]);
  // Doing it again takes the paint as it is now.
  const now = [{ level_id: "silver" }];
  const again = finishStep(finishStep(deleted, "undo"), "redo", now);
  assert.deepEqual(planStep(again, "undo").step.paint, now);
});

test("a new edit clears what could be done again", () => {
  const one = step(side([sec("a")]), side([sec("a", { x: 1 })]));
  const history = remember(finishStep(remember(EMPTY_HISTORY, one), "undo"), one);
  assert.equal(history.future.length, 0);
});

test("steps that belong together are one, but never join a step that was undone", () => {
  const typed = (from, to) => step(side([sec("a", { name: from })]), side([sec("a", { name: to })]), { merge: "name:a" });
  let history = remember(remember(EMPTY_HISTORY, typed("", "B")), typed("B", "Ba"));
  assert.equal(history.past.length, 1);
  assert.equal(planStep(history, "undo").to.sections[0].name, "");
  history = finishStep(finishStep(history, "undo"), "redo");
  assert.equal(remember(history, typed("Ba", "Bal")).past.length, 2);
});

test("only the last fifty steps are kept", () => {
  let history = EMPTY_HISTORY;
  for (let i = 0; i < 60; i += 1) history = remember(history, step(side([sec("a", { x: i })]), side([sec("a", { x: i + 1 })])));
  assert.equal(history.past.length, 50);
  assert.equal(history.past[0].before.sections[0].x, 10);
});

test("applying a side replaces its sections and leaves the rest", () => {
  const got = applySide(["b"], side([sec("b", { x: 5, sortOrder: 1 })], [chair("3", "b")]),
    [sec("a"), sec("b", { sortOrder: 1 }), sec("c", { sortOrder: 2 })], [chair("1", "a"), chair("2", "b")]);
  assert.deepEqual(got.sections.map((s) => `${s.id}${s.x}`), ["a0", "b5", "c0"]);
  assert.deepEqual(got.seats.map((s) => s.id), ["1", "3"]);
});
