import assert from "node:assert/strict";
import test from "node:test";

import { countLines, describePage } from "./look.js";

const text = (value, size, lines, more = {}) => ({ text: value, size, lines, title: false, cut: false, off: false, ...more });
const page = (more) => ({ width: 390, phone: true, height: 4220, sideways: false, bar: 76, sections: [{ type: "top", height: 760 }, { type: "register", height: 422 }], part: "top", texts: [], uneven: [], ...more });

test("the page is described with sizes and lines, and what looks wrong is named", () => {
  const address = "Barre Opera House, 6, North Main Street, Barre Downtown Historic District, Barre, Washington County, Vermont, 05641, United States";
  const said = describePage(page({
    texts: [text("Solas - Shamrock City Tour", 30, 3, { title: true }), text("Fri, Mar 5, 2027", 16, 1), text(address, 16, 9), text("Solas is hailed as &ldquo;the finest&rdquo;", 19, 7)],
    uneven: [{ short: { text: "Fri, Mar 5, 2027 / 08:00", lines: 2 }, long: { text: address, lines: 10 } }],
  }));
  assert.match(said, /^The phone page as it shows now, 390px wide and 5 screens long\. A buy bar covers the bottom 76px\./);
  assert.match(said, /top 0\.9, tickets 0\.5\./);
  assert.match(said, /- Title "Solas - Shamrock City Tour": 30px, 3 lines/);
  assert.match(said, /Uneven side by side: "Fri, Mar 5, 2027 \/ 08:00" takes 2 lines next to "Barre Opera House, 6, .*…" with 10\./);
  assert.match(said, /Shows stray code: ".*&ldquo;/);
  assert.match(said, /Long text in large letters/);
  assert.ok(said.length < 1200);
});

test("a text is told with the name its size goes by", () => {
  const said = describePage(page({ texts: [text("08:00 GMT-5", 16, 1, { name: "facts-details" }), text("Gala", 40, 1, { title: true })] }));
  assert.match(said, /- "08:00 GMT-5" \[facts-details\]: 16px, 1 line/);
  assert.match(said, /- Title "Gala": 40px, 1 line/);
});

test("lines are counted from the boxes text takes up, not from how tall its button is", () => {
  const box = (top, height = 20) => ({ top, height, bottom: top + height });
  assert.equal(countLines([box(12)]), 1);
  assert.equal(countLines([box(0), box(2, 16), box(22), box(44)]), 3);
  assert.equal(countLines([box(0, 40), box(36, 40)]), 2);
  assert.equal(countLines([]), 0);
});

test("a page with nothing wrong says so, and a missing section is named as missing", () => {
  assert.match(describePage(page({ texts: [text("Gala", 40, 1, { title: true })] })), /Nothing is cut off, uneven or off the screen here\.$/);
  assert.match(describePage(page({ part: null })), /That section isn't on the page\.$/);
});
