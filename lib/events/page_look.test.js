import test from "node:test";
import assert from "node:assert/strict";

import { coverCanGo, lookCss, markLines, markTitle, resolveCover, resolveMark, resolveParts, resolveSections, resolveStyles, withParts, withSection, withStyles } from "./page_look.js";

const css = (theme, more = {}) => lookCss({ theme: { colors: { bg: "#161616" }, ...theme }, layout: "classic", ...more });

test("a page nobody fine-tuned gets no rules at all", () => {
  assert.equal(css({}), "");
  assert.equal(css({ textStyles: {}, parts: {}, sections: {}, coverLook: {}, titleMark: null }, { phone: {} }), "");
});

test("only what can be set on a text is kept", () => {
  assert.deepEqual(resolveStyles({ title: { weight: "bold", size: 4 }, prices: { align: "left" }, "buy-button": { color: "accent", italic: true }, nope: { weight: "bold" }, facts: { color: "#ABCDEF" } }), { title: { weight: "bold" }, facts: { color: "#ABCDEF" }, "buy-button": { italic: true } });
  const styles = withStyles({ title: { weight: "bold", italic: true } }, { title: { italic: null }, facts: { align: "center" } });
  assert.deepEqual(styles, { title: { weight: "bold" }, facts: { align: "center" } });
  assert.deepEqual(withStyles(styles, { title: null }), { facts: { align: "center" } });
});

test("a text colour nobody could read on the page is left out", () => {
  assert.match(css({ textStyles: { facts: { color: "#ffcc00" } } }), /color:#ffcc00/);
  assert.doesNotMatch(css({ textStyles: { facts: { color: "#181818" } } }), /#181818/);
});

test("phones follow the computer page until they have a style of their own", () => {
  const rules = css({ textStyles: { facts: { align: "center" } } }, { phone: { textStyles: { facts: { align: "left" } } } });
  const of = (page) => rules.split("[data-page=").filter((part) => part.startsWith(`"${page}"`)).join("");
  assert.match(of("computer"), /text-align:center/);
  assert.match(of("phone"), /text-align:left/);
  assert.doesNotMatch(of("phone"), /text-align:center/);
});

test("a part that is back to normal isn't stored, and a phone can bring one back", () => {
  assert.deepEqual(withParts({ map: false }, { map: true, share: false }), { share: false });
  assert.deepEqual(withParts({}, { map: true }, { map: false }), { map: true });
  assert.deepEqual(resolveParts({ map: "no", price: false, tags: false }), { tags: false });
  assert.match(css({ parts: { map: false } }), /data-part="map"\]\{display:none/);
  assert.equal(coverCanGo({ layout: "split" }), false);
  assert.equal(coverCanGo({ layout: "classic", hero: "classic" }), true);
  assert.equal(coverCanGo({ layout: "classic", hero: "banner" }), false);
});

test("a cover with the title on it stays dark enough to read", () => {
  assert.match(css({ coverLook: { darkness: 0 }, hero: "banner" }), /brightness\(0\.7\)/);
  assert.match(css({ coverLook: { darkness: 0 }, hero: "classic" }), /brightness\(1\)/);
  assert.deepEqual(resolveCover({ shape: "round", focus: 120, darkness: 40 }), { darkness: 40 });
});

test("a section keeps only what it can have", () => {
  assert.deepEqual(resolveSections({ faq: { closed: true, lines: 5, above: "normal" }, sponsors: { closed: true }, about: { lines: 5, background: "#112233" } }), { faq: { closed: true }, about: { lines: 5, background: "#112233" } });
  assert.deepEqual(withSection({ faq: { closed: true } }, "faq", { closed: undefined }), {});
});

test("the marked words are found whatever their case, and the title stays whole", () => {
  const mark = resolveMark({ text: " gala ", style: "sparkly" });
  assert.deepEqual(mark, { text: "gala", style: "accent" });
  assert.deepEqual(markTitle("Summer Gala 2027", mark), ["Summer ", "Gala", " 2027"]);
  assert.deepEqual(markTitle("Winter Ball", mark), ["Winter Ball", "", ""]);
  assert.equal(resolveMark({ text: "  " }), null);
  assert.deepEqual(markLines(["HARBOUR LIGHTS", "GALA"], { text: "lights gala" }), [["HARBOUR ", "LIGHTS", ""], ["", "GALA", ""]]);
  assert.deepEqual(markLines(["Summer", "Gala"], mark), [["Summer", "", ""], ["", "Gala", ""]]);
  assert.deepEqual(markLines(["Winter Ball"], null), [["Winter Ball", "", ""]]);
});
