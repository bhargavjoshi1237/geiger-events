import { PAGE_LANGUAGES, TRANSLATED_FIELDS, TRANSLATED_LISTS, eventLanguages, storedLanguages, translationProgress } from "../events/page_text.js";
import { findGroup } from "./groups.js";
import { listItems } from "./lists.js";
import { refuse } from "./refuse.js";
import { clip } from "./values.js";

// The page in other languages: which ones it has, and the organizer's own words in each.

export const LANGUAGE_NAMES = PAGE_LANGUAGES.map((language) => language.name);
const LONGEST = { description: 10_000 };
const LISTS = Object.keys(TRANSLATED_LISTS);
const COLUMNS = new Set(["name", "summary"]);
const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const filled = (value) => Boolean(String(value ?? "").trim());

// The event as the page reads it, with an id on every item so each one can be translated.
const pageOf = (row) => ({
  ...Object.fromEntries(TRANSLATED_FIELDS.map((field) => [field, COLUMNS.has(field) ? row[field] : row.metadata?.[field]])),
  ...Object.fromEntries(LISTS.map((list) => [list, listItems(findGroup(`event.${list}`), row.metadata?.[list])])),
  translations: row.metadata?.translations,
});

// Everything a translation still lacks, as the names translate_page takes.
function missing(page, locale) {
  const words = page.translations?.[locale] || {};
  const lacks = (list, item) => TRANSLATED_LISTS[list].some((key) => filled(item[key]) && !filled(words[list]?.[item.id]?.[key]));
  return [
    ...TRANSLATED_FIELDS.filter((field) => filled(page[field]) && !filled(words[field])),
    ...LISTS.flatMap((list) => page[list].filter((item) => lacks(list, item)).map((item) => `${list} ${item.id}`)),
  ];
}

export function languageLine(row) {
  const [main, ...others] = eventLanguages({ languages: row.metadata?.languages });
  const page = pageOf(row);
  const parts = others.map(({ name, locale }) => {
    const { done, total } = translationProgress(page, locale);
    return `also in ${name}, ${done} of ${total} texts translated`;
  });
  return [`written in ${main.name}`, ...parts].join("; ");
}

export function languageText(row, { max = 120, whole = false } = {}) {
  const page = pageOf(row);
  const [, ...others] = eventLanguages({ languages: row.metadata?.languages });
  const line = (label, value, most = max) => `  ${label}: ${whole ? String(value).slice(0, most) : clip(value, most)}`;
  const gaps = others.map(({ name, locale }) => [name, missing(page, locale)]).filter(([, list]) => list.length);
  const texts = () => [
    "  Texts to translate:",
    ...TRANSLATED_FIELDS.filter((field) => filled(page[field])).map((field) => line(field, page[field], LONGEST[field] ? 5000 : max)),
    ...LISTS.flatMap((list) => page[list].map((item) => line(`${list} ${item.id}`, TRANSLATED_LISTS[list].filter((key) => filled(item[key])).map((key) => `${key}: ${item[key]}`).join("; ")))),
  ];
  return [
    `event.languages: Languages. The page in other languages, changed with translate_page. It can be in ${LANGUAGE_NAMES.join(", ")}.`,
    `  Now: ${languageLine(row)}.`,
    ...gaps.map(([name, list]) => `  ${name} still lacks: ${clip(list.join(", "), 400)}`),
    ...(whole ? texts() : []),
  ].join("\n");
}

function translated(name, value) {
  const text = String(value ?? "").trim();
  const most = LONGEST[name] || 1000;
  if (text.length > most) throw refuse(`${name} can be at most ${most} characters.`);
  return text;
}

// One item's words onto the ones it has. An empty text goes back to the original.
function itemWords(page, words, { list, id, ...given }) {
  if (!LISTS.includes(list)) throw refuse(`Each of items needs list, one of ${LISTS.join(", ")}.`);
  const keys = TRANSLATED_LISTS[list];
  const item = page[list].find((other) => String(other.id) === String(id));
  if (!item) throw refuse(`${list} has no item "${clip(id, 60)}". It has: ${clip(page[list].map((other) => other.id).join(", "), 400) || "none"}.`);
  const named = Object.keys(given);
  if (!named.length || named.some((key) => !keys.includes(key))) throw refuse(`An item of ${list} takes ${keys.join(" and ")}.`);
  const next = { ...words[list]?.[item.id], ...Object.fromEntries(named.map((key) => [key, translated(key, given[key])])) };
  return { ...words, [list]: { ...words[list], [item.id]: next } };
}

const PATH = ["metadata", "languages"];
const planned = (text, edits, notes = []) => ({ target: "event.languages", title: "Languages", section: "localization", lines: text ? [{ text }] : [], notes, edits });

// English is only a starting point until someone chooses a language, so it goes when another one is named.
function writeIn(target, now, chosen) {
  const others = chosen ? now.filter((item) => item.locale !== target.locale) : [];
  const next = [{ ...target, isDefault: true }, ...others.map((item) => ({ ...item, isDefault: false }))];
  return planned(`Written in ${target.name}`, [{ path: PATH, value: storedLanguages(next) }]);
}

function removeLanguage(target, now) {
  if (!now.some((item) => item.locale === target.locale)) throw refuse(`The page isn't in ${target.name}.`);
  return planned(`${target.name} removed`, [{ path: PATH, value: storedLanguages(now.filter((item) => item.locale !== target.locale)) }], ["The translation is kept in case it's added again."]);
}

export function planLanguages(row, { language, written = false, remove = false, items = [], ...fields }) {
  const target = PAGE_LANGUAGES.find((item) => item.name === language);
  const stored = row.metadata?.languages;
  const chosen = Array.isArray(stored) && stored.length > 0;
  const now = eventLanguages({ languages: stored });
  const isMain = now[0].locale === target.locale;
  const wordless = !items.length && !Object.keys(fields).length;

  if (written && !wordless) throw refuse("Send no texts with written, because the event's own texts are already in that language.");
  if (written) return isMain ? planned("", []) : writeIn(target, now, chosen);
  if (isMain) throw refuse(`The event is written in ${language}. Change its own texts instead${chosen ? "" : ", or first say with written which language it's in"}.`);
  if (remove) return removeLanguage(target, now);
  if (wordless) throw refuse("Send the translated texts too. Read event.languages for the ones there are.");

  const page = pageOf(row);
  const before = page.translations?.[target.locale];
  let words = isObject(before) ? before : {};
  for (const [field, value] of Object.entries(fields)) {
    if (!filled(page[field])) throw refuse(`The event has no ${field} to translate.`);
    words = { ...words, [field]: translated(field, value) };
  }
  for (const item of items) words = itemWords(page, words, item);

  // Older items have no id of their own, and a translation is kept by id.
  const unnamed = [...new Set(items.map((item) => item.list))].filter((list) => !row.metadata[list].every((item) => item?.id != null));
  const has = now.some((item) => item.locale === target.locale);
  const edits = [
    ...(has ? [] : [{ path: PATH, value: storedLanguages([...now, target]) }]),
    ...unnamed.map((list) => ({ path: ["metadata", list], value: page[list] })),
    { path: ["metadata", "translations", target.locale], value: words },
  ];
  const after = { ...page, translations: { [target.locale]: words } };
  const { done, total } = translationProgress(after, target.locale);
  const left = missing(after, target.locale);
  return planned(`${has ? language : `${language} added`}: ${done} of ${total} texts translated`, edits, left.length ? [`Still in the original: ${clip(left.join(", "), 400)}.`] : []);
}
