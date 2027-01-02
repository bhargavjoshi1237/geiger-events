import assert from "node:assert/strict";
import test from "node:test";

import { PAGE_LANGUAGES, PAGE_TEXT_KEYS, eventLanguages, localizeEvent, pageText, translationProgress } from "./page_text.js";
import { SECTION_TITLE_DEFAULTS } from "./section_titles.js";

test("every fixed word exists in every language, with the same placeholders", () => {
  const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const { locale } of PAGE_LANGUAGES.slice(1)) {
    for (const key of PAGE_TEXT_KEYS) {
      const text = pageText({ locale }, key);
      assert.ok(text, `${locale}: ${key}`);
      assert.equal(holes(text), holes(key), `${locale}: ${key}`);
    }
  }
  for (const title of Object.values(SECTION_TITLE_DEFAULTS)) assert.ok(PAGE_TEXT_KEYS.includes(title), title);
});

test("placeholders are filled and unknown words stay", () => {
  assert.equal(pageText({ locale: "de-DE" }, "In {n} days", { n: 3 }), "In 3 Tagen");
  assert.equal(pageText({ locale: "it-IT" }, "Something else"), "Something else");
  assert.equal(pageText({}, "Get tickets"), "Get tickets");
  assert.equal(pageText({ locale: "es-ES" }, "Get Tickets"), pageText({ locale: "es-ES" }, "Get tickets"));
  assert.equal(pageText({ locale: "de-DE" }, "On sale 4 Jan, 10:00 AM"), "Verkaufsstart: 4 Jan, 10:00 AM");
  assert.equal(pageText({ locale: "de-DE" }, "On sale now and {n}", { n: 2 }), "Verkaufsstart: now and {n}");
});

test("the default language comes first; languages the page can't show are left out", () => {
  const event = { languages: [{ locale: "en-GB", name: "English" }, { locale: "it-IT", isDefault: true }, { locale: "xx-XX" }] };
  assert.deepEqual(eventLanguages(event).map((l) => l.locale), ["it-IT", "en-GB"]);
  assert.deepEqual(eventLanguages({}).map((l) => l.locale), ["en-GB"]);
});

test("translated texts replace the original, item by item, and gaps keep it", () => {
  const event = {
    name: "Gala", summary: "A night", faq: [{ id: "a", q: "Parking?", a: "Yes" }, { id: "b", q: "Food?", a: "No" }],
    languages: [{ locale: "en-GB", isDefault: true }, { locale: "fr-FR" }],
    translations: { "fr-FR": { name: "Le gala", summary: " ", faq: { a: { q: "Parking ?" } } } },
  };
  const fr = localizeEvent(event, "fr");
  assert.equal(fr.locale, "fr-FR");
  assert.equal(fr.name, "Le gala");
  assert.equal(fr.summary, "A night");
  assert.deepEqual(fr.faq[0], { id: "a", q: "Parking ?", a: "Yes" });
  assert.equal(localizeEvent(event, "de-DE").name, "Gala");
  assert.deepEqual(translationProgress(event, "fr-FR"), { done: 2, total: 6 });
});
