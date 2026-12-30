import assert from "node:assert/strict";
import test from "node:test";

import { phoneLines, resolvePhone, withPhone, withPhoneSection } from "./phone_design.js";
import { phoneSequence, titleFontSize } from "./phone_layout.js";

test("only differences are kept, and what makes no sense is dropped", () => {
  assert.deepEqual(resolvePhone(undefined), {});
  assert.deepEqual(resolvePhone("small"), {});
  assert.deepEqual(resolvePhone({ titleSize: 100, titleAlign: "sideways", tagline: true, guestBios: "no", buyLabel: "  ", order: [], sections: { faq: {} } }), {});
  assert.deepEqual(resolvePhone({ titleSize: 85, layout: "stack", tagline: false, guestBios: false }), { titleSize: 85, layout: "stack", tagline: false, guestBios: false });
});

test("sizes stay readable and on their steps", () => {
  assert.equal(resolvePhone({ titleSize: 83 }).titleSize, 85);
  assert.equal(resolvePhone({ titleSize: 20 }).titleSize, undefined);
  assert.equal(resolvePhone({ headingSize: 400 }).headingSize, undefined);
  // However far down it goes, the browser never draws it smaller than this.
  assert.match(titleFontSize(["Design Week"], {}, { cap: 40, scale: 0.6 }), /^max\(22px, min\(24px, /);
});

test("a larger title still has to fit its longest word", () => {
  const usual = titleFontSize(["Volkanovski", "vs Evloev"], {});
  const larger = titleFontSize(["Volkanovski", "vs Evloev"], {}, { scale: 1.3 });
  assert.equal(larger.split("/")[1], usual.split("/")[1]);
  assert.match(larger, /^min\(94px/);
});

test("setting something back makes the phone follow the computer page again", () => {
  const one = withPhone({}, { titleSize: 85, titleAlign: "center" });
  assert.deepEqual(withPhone(one, { titleSize: undefined }), { titleAlign: "center" });
  const folded = withPhoneSection(one, "faq", { closed: true, first: 3 });
  assert.deepEqual(folded.sections, { faq: { closed: true, first: 3 } });
  assert.deepEqual(withPhoneSection(folded, "faq", { closed: false, first: undefined }), one);
});

test("the tickets can't be hidden, and only lists can be cut short", () => {
  assert.equal(withPhoneSection({}, "tickets", { show: false }).sections, undefined);
  assert.equal(withPhoneSection({}, "about", { first: 3 }).sections, undefined);
  assert.deepEqual(withPhoneSection({}, "faq", { first: 0 }).sections, { faq: { first: 0 } });
  assert.equal(withPhoneSection({}, "faq", { first: null }).sections, undefined);
});

const blocks = ["about", "schedule", "guests", "location", "faq"].map((type) => ({ id: type, type }));
const keys = (list) => list.map((block) => block.id);

test("without an order of its own a phone keeps the layout's", () => {
  assert.deepEqual(keys(phoneSequence(blocks, { layout: "classic", gallery: true })), ["about", "gallery", "tickets", "schedule", "guests", "location", "faq"]);
  assert.deepEqual(keys(phoneSequence(blocks, { layout: "stack" })), ["tickets", "about", "schedule", "guests", "location", "faq"]);
});

test("a chosen order wins, and sections it doesn't name follow their usual neighbour", () => {
  const image = { id: "image-4", type: "image" };
  const page = [blocks[0], image, ...blocks.slice(1)];
  assert.deepEqual(keys(phoneSequence(page, { order: ["faq", "tickets", "about", "gone"] })), ["faq", "tickets", "schedule", "guests", "location", "about", "image-4"]);
  // Nothing is lost or shown twice, whatever was stored.
  for (const order of [["location"], ["image-4", "image-4"], ["tickets", "faq", "schedule"], ["nothing"]]) {
    assert.deepEqual(keys(phoneSequence(page, { order })).toSorted(), [...keys(page), "tickets"].toSorted());
  }
});

test("what a phone does differently reads as plain lines", () => {
  const lines = phoneLines({ layout: "stack", titleSize: 85, tagline: false, order: ["faq", "about"], sections: { faq: { closed: true, first: 3 }, guests: { show: false } } }, (key) => ({ faq: "FAQ", about: "About", guests: "Guests" })[key]);
  assert.deepEqual(lines, ["Layout: Card stack", "Title size: 85%", "Tagline hidden", "Order: FAQ, About", "FAQ starts folded", "FAQ: first 3 shown", "Guests hidden"]);
});
