import { test } from "node:test";
import assert from "node:assert/strict";

import { createSeatMapEdits, nextSteps, patchView } from "./seat_map_edits.js";

const section = (id, over = {}) => ({
  id, seatMapId: "map", name: `Section ${id}`, kind: "seated", x: 10, y: 10, width: 20, height: 10, rotation: 0,
  layout: { rows: 1, seatsPerRow: 2 }, capacity: 0, sortOrder: 0, viewUrl: "", viewPath: "", ...over,
});
const chair = (id, sectionId, over = {}) => ({ id, sectionId, rowLabel: "A", seatLabel: id, x: 12, y: 12, kind: "standard", note: "", companionOf: null, active: true, ...over });
const clone = (value) => JSON.parse(JSON.stringify(value));
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// A small stand-in for the database. `hold()` keeps the next save waiting until it's let go; `answer` is what the next save says instead of saving.
function setup(sections, seats) {
  const db = { id: "map", aspect: "1/1", config: {}, sections: clone(sections), seats: clone(seats) };
  const said = [];
  const calls = [];
  const box = { db, said, calls, answer: null, gate: null };
  box.hold = () => {
    let open;
    box.gate = new Promise((resolve) => (open = resolve));
    return () => {
      box.gate = null;
      open();
    };
  };
  const turn = async (name, args) => {
    calls.push([name, args]);
    if (box.gate) await box.gate;
    const { answer } = box;
    box.answer = null;
    if (answer === "throw") throw new Error("No network");
    return answer;
  };
  const sideOf = (ids) => clone({ sections: db.sections.filter((s) => ids.includes(s.id)), seats: db.seats.filter((s) => ids.includes(s.sectionId)) });
  const api = {
    load: async () => (calls.push(["load"]), clone(db)),
    async saveSections(patches) {
      const answer = await turn("saveSections", patches);
      if (answer !== null) return answer;
      const ids = patches.map((p) => p.id);
      const before = sideOf(ids);
      for (const { id, patch } of patches) {
        const at = db.sections.findIndex((s) => s.id === id);
        db.sections[at] = { ...db.sections[at], ...patch, layout: { ...db.sections[at].layout, ...patch.layout } };
      }
      return { before, after: sideOf(ids), paint: [] };
    },
    async putSections({ sections: put, seats: chairs, remove, seen, paint }) {
      const answer = await turn("putSections", { put, chairs, remove, seen, paint });
      if (answer !== null) return answer;
      const ids = [...put.map((s) => s.id), ...remove];
      db.sections = [...db.sections.filter((s) => !ids.includes(s.id)), ...clone(put)];
      db.seats = [...db.seats.filter((s) => !ids.includes(s.sectionId)), ...clone(chairs)];
      return { ok: true, paint: remove.length ? [{ level_id: "gold" }] : [] };
    },
    async updateSeats(ids, patch) {
      if ((await turn("updateSeats", { ids, patch })) !== null) return false;
      db.seats = db.seats.map((s) => (ids.includes(s.id) ? { ...s, ...patch } : s));
      return true;
    },
    async updateSection(id, patch) {
      if ((await turn("updateSection", { id, patch })) !== null) return null;
      db.sections = db.sections.map((s) => (s.id === id ? { ...s, ...patch } : s));
      return {};
    },
    async saveFloor(config) {
      if ((await turn("saveFloor", config)) !== null) return null;
      db.config = config;
      return {};
    },
  };
  box.edits = createSeatMapEdits({ api, say: (why, about) => said.push([why, about.kind, about.reloaded]) });
  box.at = (id) => box.edits.get().shown.sections.find((s) => s.id === id);
  box.seat = (id) => box.edits.get().shown.seats.find((s) => s.id === id);
  return box;
}

const open = async (...args) => {
  const box = setup(...args);
  await box.edits.load();
  return box;
};
const two = () => open([section("a"), section("b", { x: 60, sortOrder: 1 })], [chair("1", "a"), chair("2", "a"), chair("3", "b")]);
const move = (id, x) => [{ id, patch: { x } }];

test("a change shows at once, with its chairs, and is saved in order", async () => {
  const box = await two();
  const letGo = box.hold();
  const first = box.edits.editSections("Move", move("a", 30));
  assert.equal(box.at("a").x, 30);
  assert.equal(box.seat("1").x, 32);
  box.edits.editSections("Move", move("b", 70));
  await tick();
  assert.equal(box.calls.filter(([name]) => name === "saveSections").length, 1);
  letGo();
  await first;
  await tick();
  assert.deepEqual(box.db.sections.map((s) => s.x), [30, 70]);
});

test("a later change stays on the screen when an earlier save lands, and when it's refused", async () => {
  for (const answer of [null, "locked"]) {
    const box = await two();
    const letGo = box.hold();
    box.answer = answer;
    const first = box.edits.editSections("Turn", [{ id: "a", patch: { rotation: 45, name: "Old" } }]);
    const second = box.edits.editSections("Rename", [{ id: "a", patch: { name: "New" } }]);
    letGo();
    await first;
    assert.equal(box.at("a").name, "New");
    assert.equal(box.at("a").rotation, answer ? 0 : 45);
    await second;
    assert.equal(box.db.sections[0].name, "New");
    assert.equal(box.edits.get().waiting.length, 0);
  }
});

test("a drag that is going on isn't disturbed by a save landing", async () => {
  const box = await two();
  const letGo = box.hold();
  const save = box.edits.editSections("Rename", [{ id: "b", patch: { name: "Balcony" } }]);
  box.edits.preview(move("a", 44));
  letGo();
  await save;
  assert.equal(box.at("a").x, 44);
  assert.equal(box.edits.get().view.sections[0].x, 10);
  box.edits.preview(null);
  assert.equal(box.at("a").x, 10);
});

test("locked puts the screen back without reading the map again and keeps the history", async () => {
  const box = await two();
  await box.edits.editSections("Move", move("a", 30));
  box.answer = "locked";
  assert.equal(await box.edits.editSections("Rows", [{ id: "a", patch: { layout: { rows: 0 } } }]), false);
  assert.equal(box.at("a").layout.rows, 1);
  assert.deepEqual(box.said, [["locked", "edit", false]]);
  assert.equal(box.calls.filter(([name]) => name === "load").length, 1);
  assert.equal(box.edits.get().steps.undo, "Move");
});

test("stale reads the map again and forgets the history; a failed save only reads it again", async () => {
  const box = await two();
  await box.edits.editSections("Move", move("a", 30));
  box.db.sections[1].name = "Changed elsewhere";
  box.answer = false;
  await box.edits.editSections("Move", move("a", 50));
  assert.equal(box.at("a").x, 30);
  assert.equal(box.at("b").name, "Changed elsewhere");
  assert.equal(box.edits.get().steps.undo, "Move");
  box.answer = "stale";
  await box.edits.editSections("Move", move("a", 50));
  assert.equal(box.edits.get().steps.undo, null);
  assert.deepEqual(box.said, [["failed", "edit", true], ["stale", "edit", true]]);
});

test("undo and redo put back sections, chair types and notes", async () => {
  const box = await two();
  await box.edits.editSections("Move", move("a", 30));
  await box.edits.editSeats("Type", ["1", "2"], { kind: "wheelchair" });
  await box.edits.editSeats("Note", ["1"], { note: "Pillar" });
  assert.deepEqual(box.edits.get().steps, { undo: "Note", redo: null });
  await box.edits.undo();
  assert.deepEqual([box.seat("1").note, box.seat("1").kind], ["", "wheelchair"]);
  await box.edits.undo();
  assert.equal(box.db.seats.find((s) => s.id === "2").kind, "standard");
  await box.edits.undo();
  assert.equal(box.db.sections.find((s) => s.id === "a").x, 10);
  assert.deepEqual(box.edits.get().steps, { undo: null, redo: "Move" });
  await box.edits.redo();
  await box.edits.redo();
  await box.edits.redo();
  assert.deepEqual([box.at("a").x, box.seat("2").kind, box.seat("1").note], [30, "wheelchair", "Pillar"]);
});

test("undo pressed before a save lands takes that change back", async () => {
  const box = await two();
  const letGo = box.hold();
  box.edits.editSections("Move", move("a", 30));
  const undone = box.edits.undo();
  assert.deepEqual(box.edits.get().steps, { undo: null, redo: "Move" });
  letGo();
  await undone;
  assert.equal(box.at("a").x, 10);
  assert.equal(box.db.sections.find((s) => s.id === "a").x, 10);
});

test("an undo refused as locked stays where it is", async () => {
  const box = await two();
  await box.edits.editSections("Move", move("a", 30));
  box.answer = "locked";
  assert.equal(await box.edits.undo(), false);
  assert.equal(box.at("a").x, 30);
  assert.equal(box.edits.get().steps.undo, "Move");
  assert.deepEqual(box.said, [["locked", "undo", false]]);
});

test("deleting tells the database every chair it saw, and undo brings back the chairs and their paint", async () => {
  const box = await two();
  await box.edits.remove("Delete", ["a"]);
  const [, sent] = box.calls.at(-1);
  assert.deepEqual([sent.remove, sent.seen.map((s) => s.id)], [["a"], ["1", "2"]]);
  assert.equal(box.at("a"), undefined);
  await box.edits.undo();
  assert.deepEqual(box.calls.at(-1)[1].paint, [{ level_id: "gold" }]);
  assert.deepEqual(box.edits.get().shown.seats.filter((s) => s.sectionId === "a").map((s) => s.id), ["1", "2"]);
  assert.deepEqual(box.edits.get().shown.sections.map((s) => s.id), ["a", "b"]);
});

test("a section that comes back has the photo it has now, not the one from the step", async () => {
  const box = await two();
  await box.edits.editSections("Move", move("a", 30));
  await box.edits.setPhoto("a", { viewUrl: "new", viewPath: "p" });
  assert.equal(box.edits.get().steps.undo, "Move");
  await box.edits.undo();
  assert.equal(box.at("a").viewUrl, "new");
  await box.edits.redo();
  await box.edits.setPhoto("a", { viewUrl: "", viewPath: "" });
  await box.edits.remove("Delete", ["a"]);
  await box.edits.undo();
  assert.equal(box.db.sections.find((s) => s.id === "a").viewUrl, "");
});

test("a copy is made from the map as saved when its turn comes", async () => {
  const box = await two();
  box.edits.editSections("Rename", [{ id: "a", patch: { name: "Stand A" } }]);
  let copies = [];
  await box.edits.duplicate("Duplicate", ["a"], (ids) => (copies = ids));
  assert.equal(copies.length, 1);
  assert.equal(box.at(copies[0]).name, "Stand B");
  assert.equal(box.edits.get().shown.seats.filter((s) => s.sectionId === copies[0]).length, 2);
  await box.edits.undo();
  assert.equal(box.at(copies[0]), undefined);
});

test("a new section comes with its chairs", async () => {
  const box = await two();
  const added = section("c", { layout: { rows: 2, seatsPerRow: 3 }, sortOrder: 2 });
  await box.edits.add(added);
  assert.equal(box.db.seats.filter((s) => s.sectionId === "c").length, 6);
  assert.deepEqual(box.edits.get().steps, { undo: "Add Section c", redo: null });
});

test("changes to things that are gone are dropped quietly", async () => {
  const box = await two();
  box.edits.remove("Delete", ["a"]);
  await box.edits.editSeats("Type", ["1"], { kind: "house" });
  await box.edits.editSections("Move", move("a", 5));
  assert.deepEqual(box.calls.map(([name]) => name), ["load", "putSections"]);
  assert.deepEqual(box.said, []);
  assert.equal(box.edits.get().steps.undo, "Delete");
});

test("floor changes that pile up are saved together", async () => {
  const box = await two();
  const letGo = box.hold();
  const first = box.edits.editSections("Move", move("a", 30));
  box.edits.editFloor({ field: { label: "S" } });
  box.edits.editFloor({ field: { label: "St" } });
  const last = box.edits.editFloor({ aspect: "4/3" });
  assert.equal(box.edits.get().shown.field.label, "St");
  letGo();
  await first;
  await last;
  assert.deepEqual(box.calls.filter(([name]) => name === "saveFloor").map(([, config]) => config), [{ field: { label: "St" }, aspect: "4/3" }]);
  assert.equal(box.edits.get().saved.aspect, "4/3");
});

test("a place added to the floor can be undone and redone, among other changes", async () => {
  const box = await two();
  const gate = { id: "g", kind: "gate", x: 50, y: 50, label: "" };
  const letGo = box.hold();
  box.edits.editFloor({ places: [gate] }, "Add Gate");
  box.edits.editFloor({ places: [{ ...gate, x: 60 }] }, "Change Gate");
  const last = box.edits.editFloor({ aspect: "4/3" });
  assert.equal(box.edits.get().steps.undo, "Change Gate");
  letGo();
  await last;
  assert.equal(box.calls.filter(([name]) => name === "saveFloor").length, 1);
  await box.edits.undo();
  assert.deepEqual([box.db.config.places[0].x, box.db.config.aspect], [50, "4/3"]);
  await box.edits.undo();
  assert.equal(box.edits.get().shown.config.places, undefined);
  assert.equal(box.edits.get().steps.undo, null);
  await box.edits.redo();
  assert.deepEqual(box.db.config.places, [gate]);
  box.answer = false;
  assert.equal(await box.edits.undo(), false);
  assert.deepEqual([box.said.at(-1), box.edits.get().shown.config.places], [["failed", "undo", true], [gate]]);
});

test("remaking the map waits its turn, reads it again and clears the history, unless it was locked", async () => {
  const box = await two();
  const moved = box.edits.editSections("Move", move("a", 30));
  assert.equal(await box.edits.remake(async (saved) => (assert.equal(saved.sections[0].x, 30), "locked")), "locked");
  await moved;
  assert.equal(box.edits.get().steps.undo, "Move");
  await box.edits.remake(async () => {
    box.db.sections = [section("z")];
    box.db.seats = [];
    return { sections: 1 };
  });
  assert.deepEqual(box.edits.get().shown.sections.map((s) => s.id), ["z"]);
  assert.equal(box.edits.get().steps.undo, null);
});

test("a save that throws is taken back like any other, and the next one still runs", async (t) => {
  t.mock.method(console, "error", () => {});
  const box = await two();
  box.answer = "throw";
  assert.equal(await box.edits.editSections("Move", move("a", 30)), false);
  assert.equal(box.at("a").x, 10);
  assert.deepEqual(box.said, [["failed", "edit", true]]);
  assert.equal(await box.edits.editSections("Move", move("a", 40)), true);
  assert.equal(box.at("a").x, 40);
});

test("the step names count what is still waiting", () => {
  const history = { past: [{ label: "One" }, { label: "Two" }], future: [] };
  assert.deepEqual(nextSteps(history, []), { undo: "Two", redo: null });
  assert.deepEqual(nextSteps(history, [{ direction: "undo" }]), { undo: "One", redo: "Two" });
  assert.deepEqual(nextSteps(history, [{ direction: "undo" }, { label: "Three" }]), { undo: "Three", redo: null });
  assert.deepEqual(nextSteps(history, [{ direction: "redo" }, { floor: {} }]), { undo: "Two", redo: null });
});

test("a layout change keeps the rest of the layout and leaves the chairs for the save", () => {
  const view = { sections: [section("a")], seats: [chair("1", "a")] };
  const got = patchView(view, [{ id: "a", patch: { layout: { rows: 4 } } }]);
  assert.deepEqual(got.sections[0].layout, { rows: 4, seatsPerRow: 2 });
  assert.equal(got.seats, view.seats);
});

test("removed chairs keep their place, and undo puts them back", async () => {
  const box = await two();
  const letGo = box.hold();
  const saving = box.edits.showSeats("Remove 1 seat", ["1"], false);
  assert.equal(box.seat("1").active, false);
  letGo();
  assert.equal(await saving, true);
  // The whole section goes in one save, with the chair still in it.
  const [, args] = box.calls.findLast(([name]) => name === "putSections");
  assert.deepEqual(args.chairs.map((s) => [s.id, s.active]), [["1", false], ["2", true]]);
  assert.deepEqual([args.put.map((s) => s.id), args.remove], [["a"], []]);
  assert.equal(box.edits.get().steps.undo, "Remove 1 seat");
  await box.edits.undo();
  assert.equal(box.db.seats.find((s) => s.id === "1").active, true);
  await box.edits.redo();
  assert.equal(box.db.seats.find((s) => s.id === "1").active, false);
});

test("a sold chair can't be removed, and none of the others are either", async () => {
  const box = await two();
  box.answer = "locked";
  assert.equal(await box.edits.showSeats("Remove 2 seats", ["1", "2"], false), false);
  assert.deepEqual([box.seat("1").active, box.seat("2").active], [true, true]);
  assert.deepEqual(box.said, [["locked", "unseat", false]]);
  assert.equal(box.edits.get().steps.undo, null);
});

test("removing chairs that are already gone saves nothing", async () => {
  const box = await two();
  await box.edits.showSeats("Remove 1 seat", ["1"], false);
  const before = box.calls.length;
  await box.edits.showSeats("Remove 1 seat", ["1"], false);
  assert.equal(box.calls.length, before);
  assert.equal(box.edits.get().steps.undo, "Remove 1 seat");
});
