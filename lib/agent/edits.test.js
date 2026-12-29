import test from "node:test";
import assert from "node:assert/strict";

import { applyEdits, diffList, diffObject, readAt, recordEdits, touched } from "./edits.js";

const LIST = ["metadata", "faq"];
const source = (faq) => ({ columns: { name: "Gala" }, metadata: { faq, other: true } });
const item = (id, q = id) => ({ id, q });
const back = (before) => [...before].reverse();

test("list edits rebuild the new list and their record rebuilds the old one", () => {
  const cases = [
    [[item("a"), item("b"), item("c")], [item("b", "changed"), item("d")]],
    [[item("a"), item("b"), item("c")], [item("x"), item("b"), item("y"), item("z")]],
    [[item(1), item(2)], [item(2), item(1)]],
    [[{ q: "no id" }], [{ q: "no id" }, item("a")]],
    [undefined, [item("a")]],
    [[], [item("a")]],
    [[item("a"), item("a")], [item("a")]],
  ];
  for (const [before, after] of cases) {
    const start = before === undefined ? { columns: {}, metadata: {} } : source(before);
    const { edits, before: record } = recordEdits(start, diffList(LIST, before, after));
    const next = applyEdits(start, edits);
    assert.deepEqual(next.metadata.faq, after);
    assert.deepEqual(applyEdits(next, back(record)), start);
  }
});

test("one changed field is one edit, so the rest of the item stays free to change", () => {
  const edits = diffList(LIST, [item("a"), item("b")], [item("a"), item("b", "new")]);
  assert.deepEqual(edits.map((edit) => edit.path), [["metadata", "faq", "#b", "q"]]);
});

test("a value that wasn't there is taken out again, a stored null stays null", () => {
  const start = { columns: {}, metadata: { rsvp: { deadline: null } } };
  const { edits, before } = recordEdits(start, diffObject(["metadata", "rsvp"], start.metadata.rsvp, { deadline: "2027-01-01", waitlist: true }));
  assert.deepEqual(applyEdits(applyEdits(start, edits), back(before)), start);
});

test("edits that change nothing are left out", () => {
  const start = source([item("a")]);
  assert.deepEqual(recordEdits(start, [{ path: ["columns", "name"], value: "Gala" }, { path: [...LIST, "#a", "q"], value: "a" }]).edits, []);
});

test("the database is given whole keys, with null for none", () => {
  const start = source([item("a")]);
  const edits = [{ path: ["columns", "venue"], value: "Hall" }, { path: [...LIST, "#a", "q"], value: "b" }, { path: ["metadata", "map"], value: undefined }];
  assert.deepEqual(touched(start, applyEdits(start, edits), edits.map((edit) => edit.path)), {
    seen: { columns: { venue: null }, metadata: { faq: [item("a")], map: null } },
    next: { columns: { venue: "Hall" }, metadata: { faq: [item("a", "b")], map: null } },
  });
  assert.equal(readAt(start, ["metadata", "toString"]), undefined);
});
