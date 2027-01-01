import assert from "node:assert/strict";
import test from "node:test";

import { describePick } from "./pick.js";
import { cropAround } from "./shoot.js";

const text = (value, size = 16, lines = 1) => ({ text: value, size, lines, title: false, cut: false, off: false });
const report = (more) => ({ screen: 390, phone: true, part: "register", whole: false, fixed: false, kind: "button", named: "", left: 20, width: 350, height: 48, colour: "#111111", behind: "#ffffff", blank: false, texts: [text("Get tickets")], uneven: [], ...more });

test("a selected part is named for the person and measured for the assistant", () => {
  const { label, about } = describePick(report());
  assert.equal(label, "Tickets · Get tickets");
  assert.equal(about, 'On the phone page, 390px wide: a button in "tickets", 350 by 48px, 20px from the left edge.\nIts texts:\n- "Get tickets": 16px, 1 line\nText colour #111111. Behind it: #ffffff.');
});

test("a whole section goes by its own name, and a long one doesn't list every text", () => {
  const { label, about } = describePick(report({ whole: true, part: "faq", kind: "block", texts: Array.from({ length: 40 }, (_, i) => text(`Question ${i} ${"word ".repeat(20)}`)) }));
  assert.equal(label, "FAQ");
  assert.match(about, /the whole "faq" section/);
  assert.match(about, /- and 30 more/);
  assert.ok(about.length < 1500, String(about.length));
});

test("parts without words, outside a section or on a fixed bar still get a name", () => {
  assert.equal(describePick(report({ part: "location", kind: "block", texts: [], blank: true })).label, "Location & Time · Block");
  assert.match(describePick(report({ part: "location", kind: "block", texts: [], blank: true })).about, /come out blank/);
  assert.equal(describePick(report({ part: "top", kind: "picture", named: 'Poster <of> "it"', texts: [] })).label, "Top of page · Poster of it");
  const bar = describePick(report({ part: null, fixed: true }));
  assert.equal(bar.label, "Get tickets");
  assert.match(bar.about, /a button in a bar or window that stays on the screen/);
  assert.match(describePick(report({ kind: "text", texts: [text("One")] })).about, /: a text in "tickets"/);
});

test("the picture of a part shows what is around it, and never runs past the page", () => {
  const phone = { width: 390, height: 5000 };
  const small = cropAround({ left: 20, top: 1000, width: 100, height: 20 }, phone);
  assert.deepEqual([small.left, small.across, small.from, small.height], [0, 390, 880, 260]);
  const corner = cropAround({ left: 1200, top: 4990, width: 60, height: 10 }, { width: 1280, height: 5000 });
  assert.deepEqual([corner.left + corner.across, corner.from + corner.height], [1280, 5000]);
  const tall = cropAround({ left: 0, top: 500, width: 1280, height: 4000 }, { width: 1280, height: 9000 });
  assert.deepEqual([tall.from, tall.height], [460, 1568]);
  assert.ok(tall.width * tall.tall <= 1_205_000);
});
