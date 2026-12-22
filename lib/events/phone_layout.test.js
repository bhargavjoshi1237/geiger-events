import test from "node:test";
import assert from "node:assert/strict";

import { arrangeSchedule, phoneOrder, posterLines, splitDash, splitLead, splitTitle, titleFontSize } from "./phone_layout.js";

const guests = ["Ana Diaz", "Bo Lee", "Cy Wu", "Di Ray"].map((name) => ({ name, image: "x.jpg" }));
const slot = (by, time, title) => ({ by, time, title });
const card = [
  slot("Prelims", "18:00", "Opening bout"),
  slot("Prelims", "18:30", "Second bout"),
  slot("Main card", "20:00", "CO-MAIN: Cy Wu vs Di Ray"),
  slot("Main card", "20:30", "Third bout"),
  slot("Main event", "22:00", "MAIN EVENT: Ana Diaz vs Bo Lee"),
  slot("Main event", "23:00", "Interviews"),
];

test("titles split into a small line and big lines", () => {
  assert.deepEqual(splitTitle("UFC 333: Volkanovski vs Evloev"), { kicker: "UFC 333", lines: ["Volkanovski", "vs Evloev"] });
  assert.deepEqual(splitTitle("Design Week"), { kicker: "", lines: ["Design Week"] });
});

test("a condensed heading font fills the line at 390px", () => {
  const theme = { headingUpper: true, font: { heading: "custom", headingFamily: "Oswald" } };
  assert.equal(titleFontSize(["Volkanovski", "vs Evloev"], theme), "min(72px, calc((100vw - 40px) / 5.72))");
});

test("dashes and first sentences split, abbreviations don't", () => {
  assert.deepEqual(splitDash("Category 1 — Cageside centre"), ["Category 1", "Cageside centre"]);
  assert.deepEqual(splitDash("General Admission"), ["General Admission", ""]);
  assert.deepEqual(splitLead("Flyweight, 3 rounds. Kavanagh is 10-2."), { lead: "Flyweight, 3 rounds", rest: "Kavanagh is 10-2." });
  assert.equal(splitLead("Meet Dr. Rao at the desk. Bring a badge.").lead, "Meet Dr. Rao at the desk");
});

test("a billed headliner leads and the groups run latest first", () => {
  const { lead, after, groups } = arrangeSchedule(card, guests);
  assert.equal(lead.label, "Main event");
  assert.deepEqual(lead.faces.map((g) => g.name), ["Ana Diaz", "Bo Lee"]);
  assert.deepEqual(after.map((s) => s.title), ["Interviews"]);
  assert.deepEqual(groups.map((g) => [g.name, g.start, g.items[0].title]), [
    ["Main card", "20:00", "Third bout"],
    // Nobody pictured here, so this group stays in time order.
    ["Prelims", "18:00", "Opening bout"],
  ]);
});

test("time order is kept when asked for, and when nothing is billed", () => {
  assert.equal(arrangeSchedule(card, guests, "time").lead, null);
  assert.equal(arrangeSchedule(card, guests, "time").groups[0].name, "Prelims");
  assert.equal(arrangeSchedule(card, guests, "latest").groups.at(-1).items[0].title, "Second bout");
  const talks = [slot("Ana", "9:00", "Keynote"), slot("Bo", "10:00", "Panel"), slot("Cy", "11:00", "Demo")];
  const plain = arrangeSchedule(talks, guests);
  assert.equal(plain.groups.length, 1);
  assert.deepEqual(plain.groups[0].items.map((s) => s.title), ["Keynote", "Panel", "Demo"]);
});

test("what's on goes before tickets and free-form blocks follow their section", () => {
  const { before, after } = phoneOrder(
    ["about", "image", "expect", "schedule", "guests", "location", "whosgoing", "faq", "infographics"].map((type) => ({ type })),
  );
  assert.deepEqual(before.map((b) => b.type), ["schedule"]);
  assert.deepEqual(after.map((b) => b.type), ["guests", "about", "image", "expect", "infographics", "location", "faq"]);
});

test("a layout can put its own sections first, and tickets can lead the page", () => {
  const blocks = ["text", "about", "image", "schedule", "faq"].map((type) => ({ type }));
  const types = (list) => list.map((b) => b.type);
  const magazine = phoneOrder(blocks, ["about", "tickets"]);
  assert.deepEqual(types(magazine.before), ["text", "about", "image"]);
  assert.deepEqual(types(magazine.after), ["schedule", "faq"]);
  const checkout = phoneOrder(blocks, ["tickets"]);
  assert.deepEqual(types(checkout.before), []);
  assert.deepEqual(types(checkout.after), ["text", "schedule", "about", "image", "faq"]);
});

test("poster names break into short lines and lose no words", () => {
  assert.deepEqual(posterLines("UFC 333: Volkanovski vs Evloev"), ["UFC 333", "Volkanovski", "vs Evloev"]);
  const long = "International Conference on Applied Machine Learning";
  assert.equal(posterLines(long).join(" "), long);
  assert.ok(posterLines(long).every((l) => l.length <= 13));
  assert.deepEqual(posterLines(""), []);
});

test("a smaller title keeps its own limit and margins", () => {
  assert.match(titleFontSize(["Design", "Week"], {}, { cap: 34, inset: 60 }), /^min\(34px, calc\(\(100vw - 60px\)/);
});
