import assert from "node:assert/strict";
import test from "node:test";

import { cropOf, describePictures } from "./shoot.js";

const phone = { width: 390, height: 9000 };
const computer = { width: 1280, height: 9000 };

test("a picture holds the whole section with a little room, and stays small enough to be cheap", () => {
  const short = cropOf({ top: 1000, bottom: 1400 }, phone);
  assert.deepEqual(short, { from: 988, whole: 424, height: 424, width: 780, tall: 848 });
  for (const page of [phone, computer]) {
    const { width, tall } = cropOf({ top: 0, bottom: 5000 }, page);
    assert.ok(width * tall <= 1_205_000 && Math.max(width, tall) <= 1568, `${width}x${tall}`);
  }
});

test("a long section is cut off instead of shrunk, and never runs past the page", () => {
  const long = cropOf({ top: 100, bottom: 4000 }, phone);
  assert.deepEqual([long.height, long.whole, long.width], [1568, 3924, 390]);
  const last = cropOf({ top: 8900, bottom: 9000 }, phone);
  assert.equal(last.from + last.height, 9000);
});

test("the assistant is told what its pictures show and leave out", () => {
  const blob = new Blob(["x"], { type: "image/jpeg" });
  const said = describePictures({ pictures: [{ part: "register", blob, height: 1568, whole: 3000 }, { part: "faq", blob, height: 400, whole: 400 }], missing: ["guests"], blank: 1 }, "phone");
  assert.deepEqual(said.pictures.map((file) => file.name), ["tickets, phone page.jpg", "faq, phone page.jpg"]);
  assert.match(said.content, /one picture each: tickets \(the first 1568 of 3000px\), faq\. Not on the page: guests\./);
  assert.match(said.content, /come out blank/);
  assert.equal(said.is_error, undefined);
  const none = describePictures({ pictures: [], missing: ["faq"], blank: 0 }, "computer");
  assert.deepEqual([none.content, none.is_error], ["Not on the page: faq.", true]);
});
