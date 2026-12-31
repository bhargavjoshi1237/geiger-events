import test from "node:test";
import assert from "node:assert/strict";

import { fitted, smaller } from "./picture.js";

// What Claude counts for a picture: one token for every square of 28 pixels.
const tokens = ({ width, height }) => Math.ceil(width / 28) * Math.ceil(height / 28);

test("a large picture is made smaller in the same shape, and a small one is left alone", () => {
  assert.deepEqual(fitted(1179, 2556), { width: 723, height: 1568 });
  assert.deepEqual(fitted(3840, 2160), { width: 1568, height: 882 });
  assert.deepEqual(fitted(738, 1568), { width: 738, height: 1568 });
  assert.deepEqual(fitted(20000, 3), { width: 1568, height: 1 });
  assert.equal(tokens({ width: 1179, height: 2556 }), 3956);
  assert.equal(tokens(fitted(1179, 2556)), 1456);
});

test("a PDF, and a picture the browser can't open, go up as they are", async () => {
  for (const type of ["application/pdf", "image/png"]) {
    const file = { type, name: "a" };
    assert.equal(await smaller(file), file);
  }
});
