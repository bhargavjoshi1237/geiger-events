import assert from "node:assert/strict";
import { test } from "node:test";

import { isDropdown, parseChoices } from "./fields.js";

test("choices are one per line, commas included, without blanks and repeats", () => {
  assert.deepEqual(parseChoices("Small\n Medium, tall \n\nSmall\r\nLarge"), ["Small", "Medium, tall", "Large"]);
  assert.deepEqual(parseChoices(""), []);
  assert.deepEqual(parseChoices(null), []);
});

test("a dropdown without choices is answered as text", () => {
  assert.equal(isDropdown({ type: "select", options: ["A"] }), true);
  for (const field of [{ type: "select", options: [] }, { type: "select" }, { type: "text", options: ["A"] }, null]) assert.equal(isDropdown(field), false);
});
