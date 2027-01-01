import test from "node:test";
import assert from "node:assert/strict";

import { applySection, sectionSettings } from "./schedule_items.js";

test("a schedule shows every session until a collapse point is picked", () => {
  assert.equal(sectionSettings([]).collapseAfter, 0);
  assert.equal(sectionSettings([{ title: "Doors" }]).collapseAfter, 0);
});

test("the collapse point survives saving and reordering, and odd values fall back to all", () => {
  const items = [{ title: "Doors" }, { title: "Keynote" }];
  const saved = applySection(items, { ...sectionSettings(items), collapseAfter: 4 });
  assert.equal(sectionSettings([...saved].reverse()).collapseAfter, 4);
  assert.equal(sectionSettings([{ collapseAfter: "6" }]).collapseAfter, 6);
  assert.equal(sectionSettings([{ collapseAfter: 7 }]).collapseAfter, 7);
  for (const odd of [-1, 2.5, 99, "many"]) assert.equal(sectionSettings([{ collapseAfter: odd }]).collapseAfter, 0);
});
