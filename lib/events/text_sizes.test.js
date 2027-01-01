import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

import { phoneLines, withPhone } from "./phone_design.js";
import { designWithLook, lookFromDesign } from "./saved_looks.js";
import { TEXTS, phoneSizes, resolveSizes, sizeCss, sizeLines, textNames, withSizes } from "./text_sizes.js";

test("only sizes the page can use are kept", () => {
  assert.deepEqual(resolveSizes(undefined), {});
  assert.deepEqual(resolveSizes({ facts: 85, host: 20, faq: "90", nothing: 80, constructor: 80 }), { facts: 85 });
  assert.deepEqual(resolveSizes({ title: 80, headings: 80, tags: 80, "buy-button": 90 }, "phone"), { "buy-button": 90 });
});

test("a size back at its usual one isn't kept", () => {
  assert.deepEqual(withSizes({ facts: 85, host: 90 }, { facts: 100 }), { host: 90 });
  // On a phone the usual one is the computer page's.
  assert.deepEqual(withSizes({}, { facts: 100 }, "phone", { facts: 85 }), { facts: 100 });
  assert.deepEqual(withSizes({ facts: 100 }, { facts: 85 }, "phone", { facts: 85 }), {});
});

test("phones follow the computer page except where they have their own size", () => {
  const theme = { textSizes: { title: 120, facts: 85, host: 90 } };
  assert.deepEqual(phoneSizes(theme, { textSizes: { facts: 100 } }), { facts: 100, host: 90 });
  assert.deepEqual(phoneSizes(undefined, undefined), {});
});

test("each rule is for one version of the page", () => {
  assert.equal(sizeCss({ headings: 120, "facts-details": 85 }, "computer"), '[data-page="computer"] :is(h2:not([data-text] *),[data-text="headings"]){zoom:1.2}[data-page="computer"] [data-text="facts-details"]{zoom:0.85}');
  assert.equal(sizeCss({}, "phone"), "");
  // Nothing typed into the settings can reach the page's styles.
  assert.equal(sizeCss({ 'x"]{}</style>': 80, facts: "1}</style>" }, "phone"), "");
});

test("sizes are told by the text's name, and go along with a saved design", () => {
  assert.deepEqual(sizeLines({ "facts-details": 85 }), ["Time and address size: 85%"]);
  assert.deepEqual(phoneLines(withPhone({}, { textSizes: { "facts-details": 85 } })), ["Time and address size: 85%"]);
  const look = lookFromDesign({ mode: "themed", theme: { textSizes: { host: 90 } }, phone: { textSizes: { facts: 85 } }, blocks: [] });
  const design = designWithLook({ mode: "standard" }, look, "a");
  assert.deepEqual(design.theme.textSizes, { host: 90 });
  assert.deepEqual(design.phone.textSizes, { facts: 85 });
});

test("every text marked on the page has a size, and every size a text", () => {
  const screens = new URL("../../components/internal/screens/events/", import.meta.url);
  const files = ["page_blocks.jsx", ...readdirSync(new URL("public_page/", screens), { recursive: true }).filter((name) => name.endsWith(".jsx")).map((name) => `public_page/${name.replaceAll("\\", "/")}`)];
  const marked = (from) => new Set(from.flatMap((name) => [...readFileSync(new URL(name, screens), "utf8").matchAll(/(?:data-text|\btext|\bbody)="([a-z-]+)"/g)].map((match) => match[1])));
  const [phone, all] = [marked(files.filter((name) => name.includes("/phone/"))), marked(files)];
  for (const name of all) assert.ok(TEXTS[name], name);
  // A folding row names its answer after its title.
  const details = (name) => phone.has(name) || phone.has(name.replace("-details", ""));
  for (const name of textNames("phone")) assert.ok(details(name), `phone: ${name}`);
  for (const name of textNames("computer").filter((key) => !["title", "headings"].includes(key))) assert.ok(all.has(name), `computer: ${name}`);
});
