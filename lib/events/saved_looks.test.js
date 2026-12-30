import assert from "node:assert/strict";
import test from "node:test";

import { defaultPageDesign } from "../../components/internal/screens/events/page_block_library.js";
import { designWithLook, lookFromDesign } from "./saved_looks.js";

const types = (list) => list.map((block) => block.type);
const start = defaultPageDesign();
const note = { id: "text-1", type: "richtext", props: { html: "Only for this event" } };
const made = {
  ...start,
  mode: "themed",
  viewerMode: "dark",
  theme: { base: "dark", layout: "spotlight", tagline: "One night only", colors: { brand: "#d99a3c" }, logo: { url: "https://x.example/a.svg" } },
  phone: { title: "Gala", coverUrl: "https://x.example/p.jpg", titleSize: 85, order: ["faq", "text-1", "about"], sections: { "text-1": { show: false }, faq: { closed: true } } },
  blocks: [start.blocks[1], note, start.blocks[0], ...start.blocks.slice(2).map((block, i) => (i ? block : { ...block, visible: false }))],
};

test("a look keeps the design and leaves this event's own words, pictures and blocks out", () => {
  const look = lookFromDesign(made);
  assert.equal(look.theme.tagline, "");
  assert.equal(look.theme.layout, "spotlight");
  assert.deepEqual(look.phone, { titleSize: 85, order: ["faq", "about"], sections: { faq: { closed: true } } });
  assert.ok(!types(look.blocks).includes("richtext"));
  assert.doesNotMatch(JSON.stringify(look), /Only for this event|p\.jpg|One night|Gala/);
});

test("used on another event, it changes the design and keeps that event's own parts", () => {
  const own = { id: "text-9", type: "richtext", props: { html: "Mine" } };
  const other = { ...start, blocks: [start.blocks[0], own, ...start.blocks.slice(1)], theme: { tagline: "Mine too", logo: { url: "https://x.example/b.svg" } }, phone: { title: "Short", titleSize: 120 } };
  const next = designWithLook(other, lookFromDesign(made), "look-1");
  assert.equal(next.mode, "themed");
  assert.equal(next.viewerMode, "dark");
  assert.equal(next.theme.colors.brand, "#d99a3c");
  assert.equal(next.theme.tagline, "Mine too");
  assert.equal(next.theme.logo.url, "https://x.example/b.svg");
  assert.deepEqual(next.phone, { title: "Short", titleSize: 85, order: ["faq", "about"], sections: { faq: { closed: true } } });
  assert.deepEqual(types(next.blocks).slice(0, 3), [start.blocks[1].type, start.blocks[0].type, "richtext"]);
  assert.equal(next.blocks.find((block) => block.type === start.blocks[2].type).visible, false);
  assert.deepEqual(types(next.blocks).toSorted(), types(other.blocks).toSorted());
  assert.equal(next.blocks.find((block) => block.id === "text-9").props.html, "Mine");
});

test("a new event starts with the look, and a broken one changes nothing", () => {
  const next = designWithLook(undefined, lookFromDesign(made), "look-1");
  assert.equal(next.theme.logo.url, "https://x.example/a.svg");
  assert.equal(next.presetKey, "saved:look-1");
  assert.equal(designWithLook(made, {}, "x"), made);
  assert.equal(designWithLook(made, null, "x"), made);
});
