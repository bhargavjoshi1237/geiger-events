import assert from "node:assert/strict";
import test from "node:test";

import { taglineFrom } from "./words.js";

test("a site's description becomes a clean line of whole words", () => {
  assert.equal(taglineFrom("Solas\r\nSolas is hailed as &amp;ldquo;the finest&amp;rdquo; band.\t"), "Solas Solas is hailed as \u201cthe finest\u201d band.");
  assert.equal(taglineFrom("<b>Live</b> &amp; loud"), "Live & loud");
  assert.equal(taglineFrom(undefined), "");
});

test("a long description ends at its first sentence, or at a whole word", () => {
  assert.equal(taglineFrom(`A night of Irish music in Vermont. ${"More about it. ".repeat(20)}`), "A night of Irish music in Vermont.");
  const cut = taglineFrom("music and dancing, ".repeat(20));
  assert.ok(cut.length <= 140);
  assert.match(cut, /(music|and|dancing)\u2026$/);
});
