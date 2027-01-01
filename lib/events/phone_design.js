import { SECTION_FILLS, SECTION_SPACES, cleanSpace, fillFits, partLines, resolveParts, resolveStyles, styleLines } from "./page_look.js";
import { resolveSizes, sizeLines } from "./text_sizes.js";
import { HERO_STYLES, PAGE_LAYOUTS } from "./theme.js";

// What an event page does differently on a phone. Only the differences are kept, in the page design's `phone`, so everything else follows the computer page.

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const TITLE_SIZE = { min: 60, max: 130, step: 5 };
export const HEADING_SIZE = { min: 75, max: 130, step: 5 };
export const MOST_FIRST = 30;
export const MAX_PHONE_TITLE = 120;
export const MAX_BUY_LABEL = 24;

const pick = (label, options, extra = {}) => ({ type: "pick", label, options, ...extra });
const percent = (label, range) => ({ type: "percent", label, ...range });
const text = (label, max) => ({ type: "text", label, max });
const hidden = (label) => ({ type: "hidden", label });

// Every setting a phone can have of its own. `hidden` ones can only be switched off, because on is what the page already does.
export const PHONE_SETTINGS = {
  layout: pick("Layout", PAGE_LAYOUTS),
  hero: pick("Top of the page", HERO_STYLES),
  title: text("Title on phones", MAX_PHONE_TITLE),
  titleSize: percent("Title size", TITLE_SIZE),
  titleLines: pick("Title line spacing", [
    { key: "tight", label: "Tight" },
    { key: "normal", label: "Normal" },
    { key: "airy", label: "Airy" },
  ]),
  titleAlign: pick("Title alignment", [
    { key: "left", label: "Left" },
    { key: "center", label: "Center" },
  ]),
  facts: pick("Date and place", [
    { key: "columns", label: "Side by Side" },
    { key: "stacked", label: "One Under the Other" },
  ]),
  address: pick("Address at the top", [
    { key: "short", label: "Short" },
    { key: "full", label: "Full" },
    { key: "hidden", label: "Hidden" },
  ]),
  cover: hidden("Cover picture"),
  coverUrl: text("Picture for phones", 2000),
  coverShape: pick("Cover shape", [
    { key: "strip", label: "Strip" },
    { key: "wide", label: "Wide" },
    { key: "square", label: "Square" },
    { key: "tall", label: "Tall" },
  ]),
  coverFocus: pick("Part of the picture to keep", [
    { key: "top", label: "Top" },
    { key: "center", label: "Middle" },
    { key: "bottom", label: "Bottom" },
  ]),
  tagline: hidden("Tagline"),
  host: hidden("Host"),
  headingSize: percent("Section heading size", HEADING_SIZE),
  guests: pick("Guests", [
    { key: "grid", label: "Grid" },
    { key: "swipe", label: "Swipe" },
    { key: "list", label: "List" },
  ]),
  guestPhotos: pick("Guest photos", [
    { key: "square", label: "Square" },
    { key: "tall", label: "Tall" },
    { key: "round", label: "Round" },
  ]),
  guestBios: { type: "switch", label: "Guest bios" },
  gallery: pick("Gallery", [
    { key: "swipe", label: "Swipe" },
    { key: "grid", label: "Grid" },
  ]),
  map: pick("Map", [
    { key: "small", label: "Small" },
    { key: "medium", label: "Medium" },
    { key: "large", label: "Large" },
    { key: "address", label: "Address Only" },
  ]),
  tickets: pick("Tickets", [
    { key: "rows", label: "Compact Rows" },
    { key: "prices", label: "Large Prices" },
    { key: "cards", label: "Full Cards" },
  ]),
  buyBar: pick("Buy bar", [
    { key: "bottom", label: "Bottom" },
    { key: "top", label: "Top" },
  ]),
  buyLabel: text("Buy button", MAX_BUY_LABEL),
};

export const SECTION_BACKGROUNDS = SECTION_FILLS;

// Sections known by their type; anything else on the page is known by its own id.
const NAMED = new Set(["about", "expect", "schedule", "guests", "location", "faq", "sponsors", "infographics", "gallery", "tickets"]);
export const phoneKey = (block) => (NAMED.has(block.type) ? block.type : block.id);

export const FOLDS = new Set(["about", "expect", "schedule", "guests", "location", "faq"]);
export const COUNTS = new Set(["expect", "schedule", "faq"]);
// Buyers always get to the tickets.
export const ALWAYS_SHOWN = new Set(["tickets"]);

const within = (value, { min, max, step }) => {
  const n = Math.round(Number(value) / step) * step;
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
};

// A stored or typed value as the page can use it; undefined means the phone does what the computer page does.
function clean(setting, value) {
  if (value === undefined || value === null) return undefined;
  if (setting.type === "pick") return setting.options.some((option) => option.key === value) ? value : undefined;
  if (setting.type === "hidden") return value === false ? false : undefined;
  if (setting.type === "switch") return typeof value === "boolean" ? value : undefined;
  if (setting.type === "percent") return value === 100 ? undefined : within(value, setting);
  return typeof value === "string" && value.trim() ? value.slice(0, setting.max) : undefined;
}

function cleanSection(key, value) {
  if (!isObject(value)) return undefined;
  const first = Number(value.first);
  const out = {
    ...(value.show === false && !ALWAYS_SHOWN.has(key) ? { show: false } : {}),
    ...(value.closed === true && FOLDS.has(key) ? { closed: true } : {}),
    ...(COUNTS.has(key) && value.first !== undefined && value.first !== null && Number.isInteger(first) && first >= 0 && first <= MOST_FIRST ? { first } : {}),
    ...(fillFits(value.background) ? { background: value.background } : {}),
    ...(cleanSpace(value.above) ? { above: value.above } : {}),
    ...(cleanSpace(value.below) ? { below: value.below } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

// Only what is set and makes sense, whatever was stored.
export function resolvePhone(stored) {
  const from = isObject(stored) ? stored : {};
  const out = {};
  for (const [key, setting] of Object.entries(PHONE_SETTINGS)) {
    const value = clean(setting, from[key]);
    if (value !== undefined) out[key] = value;
  }
  const textSizes = resolveSizes(from.textSizes, "phone");
  if (Object.keys(textSizes).length) out.textSizes = textSizes;
  const textStyles = resolveStyles(from.textStyles);
  if (Object.keys(textStyles).length) out.textStyles = textStyles;
  const parts = resolveParts(from.parts);
  if (Object.keys(parts).length) out.parts = parts;
  const order = Array.isArray(from.order) ? [...new Set(from.order.filter((key) => typeof key === "string" && key))] : [];
  if (order.length) out.order = order;
  const sections = Object.entries(isObject(from.sections) ? from.sections : {}).map(([key, value]) => [key, cleanSection(key, value)]).filter(([, value]) => value);
  if (sections.length) out.sections = Object.fromEntries(sections);
  return out;
}

// The phone settings with some of them changed. Undefined takes one back to what the computer page does.
export const withPhone = (stored, patch) => resolvePhone({ ...resolvePhone(stored), ...patch });

export function withPhoneSection(stored, key, patch) {
  const now = resolvePhone(stored);
  return resolvePhone({ ...now, sections: { ...now.sections, [key]: { ...now.sections?.[key], ...patch } } });
}

const sectionOf = (phone, key) => phone.sections?.[key] || {};
export const showsOnPhone = (phone, block) => sectionOf(phone, phoneKey(block)).show !== false;
export const phoneSection = (phone, block) => sectionOf(phone, phoneKey(block));

const optionLabel = (options, key) => options.find((option) => option.key === key)?.label ?? key;

function settingLine(key, value) {
  const { type, label, options } = PHONE_SETTINGS[key];
  if (type === "pick") return `${label}: ${optionLabel(options, value)}`;
  if (type === "percent") return `${label}: ${value}%`;
  if (type === "hidden") return `${label} hidden`;
  if (type === "switch") return `${label}: ${value ? "shown" : "hidden"}`;
  return key === "coverUrl" ? "Its own picture" : `${label}: ${value}`;
}

function sectionLines(name, { show, closed, first, background, above, below }) {
  return [
    show === false && `${name} hidden`,
    closed && `${name} starts folded`,
    first !== undefined && (first ? `${name}: first ${first} shown` : `${name}: all shown`),
    background && `${name} background: ${optionLabel(SECTION_BACKGROUNDS, background)}`,
    above && `Space above ${name}: ${optionLabel(SECTION_SPACES, above)}`,
    below && `Space below ${name}: ${optionLabel(SECTION_SPACES, below)}`,
  ].filter(Boolean);
}

// Everything a phone does differently, one line each. `nameOf` gives a section's name.
export function phoneLines(stored, nameOf = (key) => key) {
  const phone = resolvePhone(stored);
  return [
    ...Object.keys(PHONE_SETTINGS).filter((key) => phone[key] !== undefined).map((key) => settingLine(key, phone[key])),
    ...sizeLines(phone.textSizes, "phone"),
    ...styleLines(phone.textStyles),
    ...partLines(phone.parts),
    ...(phone.order ? [`Order: ${phone.order.map(nameOf).join(", ")}`] : []),
    ...Object.entries(phone.sections || {}).flatMap(([key, value]) => sectionLines(nameOf(key), value)),
  ];
}
