import { TEXTS, selectorOf } from "./text_sizes.js";
import { ELEVATIONS, FONT_OPTIONS, contrast, resolveFontCss } from "./theme.js";

// The finer look of an event page: how single texts are written, which small parts show, the cover, and each section's own frame.
// Only what somebody changed is kept, in the page's theme and for phones in their own settings. The page marks what these rules point at.

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const keysOf = (list) => list.map((item) => item.key);
const labelOf = (list, key) => list.find((item) => item.key === key)?.label ?? key;
const HEX = /^#[0-9a-f]{6}$/i;
// Below this a colour is as good as invisible on the page.
const LEAST_CONTRAST = 1.8;

// ---- How one kind of text is written

export const TEXT_COLORS = [
  { key: "text", label: "Text", css: "var(--foreground)" },
  { key: "muted", label: "Muted", css: "var(--text-secondary)" },
  { key: "accent", label: "Accent", css: "var(--ev-accent, var(--primary))" },
];
export const TEXT_WEIGHTS = [
  { key: "normal", label: "Normal", css: 400 },
  { key: "medium", label: "Medium", css: 500 },
  { key: "semibold", label: "Semibold", css: 600 },
  { key: "bold", label: "Bold", css: 700 },
  { key: "black", label: "Black", css: 800 },
];
export const TEXT_CASES = [
  { key: "normal", label: "As Written", css: "none" },
  { key: "upper", label: "Capitals", css: "uppercase" },
];
export const TEXT_ALIGNS = [
  { key: "left", label: "Left", css: "text-align:left;justify-content:flex-start;margin-left:0;margin-right:auto" },
  { key: "center", label: "Center", css: "text-align:center;justify-content:center;margin-left:auto;margin-right:auto" },
  { key: "right", label: "Right", css: "text-align:right;justify-content:flex-end;margin-left:auto;margin-right:0" },
];
export const TEXT_SPACINGS = [
  { key: "tight", label: "Tight", css: "-0.03em" },
  { key: "normal", label: "Normal", css: "0" },
  { key: "wide", label: "Wide", css: "0.12em" },
];

// The rest sit inside rows, where moving one text would only push it into its neighbour.
export const ALIGNED_TEXTS = ["title", "headings", "tagline", "facts", "about", "blocks", "blocks-details", "notes"];
const FONT_TEXTS = ["title"];

// What can be set on a text, and on which ones when it isn't all of them.
export const TEXT_STYLE = {
  // A button's text keeps the color that goes with the button.
  color: { label: "color", options: TEXT_COLORS, never: ["buy-button"] },
  weight: { label: "weight", options: TEXT_WEIGHTS },
  italic: { label: "italic" },
  case: { label: "letter case", options: TEXT_CASES },
  spacing: { label: "letter spacing", options: TEXT_SPACINGS },
  align: { label: "alignment", options: TEXT_ALIGNS, only: ALIGNED_TEXTS },
  font: { label: "font", options: FONT_OPTIONS, only: FONT_TEXTS },
};

export const styleFits = (name, key, value) => {
  const setting = TEXT_STYLE[key];
  if (!setting || (setting.only && !setting.only.includes(name)) || setting.never?.includes(name)) return false;
  if (key === "italic") return typeof value === "boolean";
  return keysOf(setting.options).includes(value) || (key === "color" && HEX.test(value));
};

export function resolveStyles(stored) {
  const from = isObject(stored) ? stored : {};
  const kept = Object.keys(TEXTS).map((name) => [name, Object.fromEntries(Object.entries(isObject(from[name]) ? from[name] : {}).filter(([key, value]) => styleFits(name, key, value)))]);
  return Object.fromEntries(kept.filter(([, style]) => Object.keys(style).length));
}

// Styles with some of them changed. Null takes one setting, or a whole text, back to how the page writes it.
export function withStyles(stored, patch) {
  const next = resolveStyles(stored);
  for (const [name, change] of Object.entries(patch || {})) {
    next[name] = change === null ? {} : Object.fromEntries(Object.entries({ ...next[name], ...change }).filter(([, value]) => value !== null));
  }
  return resolveStyles(next);
}

const valueWords = (key, value) => (key === "italic" ? (value ? "on" : "off") : labelOf(TEXT_STYLE[key].options, value).toLowerCase());
export const styleWords = (style) => Object.entries(style).map(([key, value]) => `${TEXT_STYLE[key].label} ${valueWords(key, value)}`).join(", ");
export const styleLines = (styles) => Object.entries(resolveStyles(styles)).map(([name, style]) => `${TEXTS[name]}: ${styleWords(style)}`);

// Table rows keep their own sides.
const MOVES = { facts: ":not(dd)" };
const OVER_COVER = new Set(["title", "tagline", "facts", "facts-details", "tags"]);

function styleRule(page, name, style, background) {
  const own = `[data-page="${page}"][data-page] ${selectorOf(name)}`;
  // The pieces inside a text have colours of their own, but another named text in there keeps its look.
  const inside = `${own}, ${own} *:not(svg, svg *, [data-mark], [data-text], [data-text] [data-text] *)`;
  const { color, align } = style;
  const ink = HEX.test(color) ? (HEX.test(background) && contrast(color, background) < LEAST_CONTRAST ? null : color) : TEXT_COLORS.find((item) => item.key === color)?.css;
  const css = (list, key) => list.find((item) => item.key === style[key])?.css;
  const written = [
    ink && `color:${ink}`,
    css(TEXT_WEIGHTS, "weight") && `font-weight:${css(TEXT_WEIGHTS, "weight")}`,
    style.italic !== undefined && `font-style:${style.italic ? "italic" : "normal"}`,
    css(TEXT_CASES, "case") && `text-transform:${css(TEXT_CASES, "case")}`,
    css(TEXT_SPACINGS, "spacing") !== undefined && `letter-spacing:${css(TEXT_SPACINGS, "spacing")}`,
    style.font && `font-family:${resolveFontCss(style.font)}`,
  ].filter(Boolean);
  const important = (list) => list.map((rule) => `${rule}!important`).join(";");
  return [
    written.length && `${inside}{${important(written)}}`,
    // A heading shares its row with a note, so it takes the room before it can move in it.
    align && `${own}${MOVES[name] ?? ""}{${important([...css(TEXT_ALIGNS, "align").split(";"), ...(name === "headings" ? ["flex-grow:1"] : [])])}}`,
  ].filter(Boolean).join("");
}

// ---- One piece of the title that stands out

export const MARK_STYLES = [
  { key: "accent", label: "Accent Color" },
  { key: "muted", label: "Muted" },
  { key: "italic", label: "Italic" },
];
export const MAX_MARK = 80;

export function resolveMark(stored) {
  const text = isObject(stored) ? String(stored.text || "").trim().slice(0, MAX_MARK) : "";
  return text ? { text, style: keysOf(MARK_STYLES).includes(stored.style) ? stored.style : "accent" } : null;
}

// The title in up to three pieces: before the marked one, the marked one, and after it.
export function markTitle(title, mark) {
  const at = mark ? title.toLowerCase().indexOf(mark.text.toLowerCase()) : -1;
  return at < 0 ? [title, "", ""] : [title.slice(0, at), title.slice(at, at + mark.text.length), title.slice(at + mark.text.length)];
}

// The same for a title broken into lines, where the marked piece can start on one and end on the next.
export function markLines(lines, mark) {
  const whole = lines.join(" ");
  const [before, marked] = markTitle(whole, mark);
  let at = 0;
  return lines.map((line) => {
    const [from, to] = [before.length, before.length + marked.length].map((point) => Math.min(Math.max(point - at, 0), line.length));
    at += line.length + 1;
    return from < to ? [line.slice(0, from), line.slice(from, to), line.slice(to)] : [line, "", ""];
  });
}

// ---- Small parts that can be left out

// Price, fees, the ticket card and the disclaimer are never on this list.
export const PARTS = {
  cover: { label: "Cover picture", phone: false },
  host: { label: "Host", phone: false },
  format: { label: "Event format" },
  tags: { label: "Tags", phone: false },
  countdown: { label: "Days to go", phone: false },
  calendar: { label: "Add To Calendar" },
  share: { label: "Share button" },
  map: { label: "Map" },
  weather: { label: "Weather" },
  nearby: { label: "Places nearby" },
  capacity: { label: "Capacity" },
  language: { label: "Language" },
  icons: { label: "Small icons" },
  numbers: { label: "Highlight numbers", phone: false },
  buy_bar: { label: "Buy bar that stays on screen", phone: false },
  mode_switch: { label: "Light and dark switch", phone: false },
  motion: { label: "Movement" },
};
export const partNames = (page) => Object.keys(PARTS).filter((name) => page !== "phone" || PARTS[name].phone !== false);

// These layouts come with a buy bar, so there it is the part that is left out.
export const BAR_LAYOUTS = new Set(["glass", "magazine", "spotlight", "stack", "zigzag"]);

export function resolveParts(stored) {
  const from = isObject(stored) ? stored : {};
  return Object.fromEntries(Object.keys(PARTS).filter((name) => typeof from[name] === "boolean").map((name) => [name, from[name]]));
}

// A part that is back to how the page comes isn't kept. Whether it comes with a buy bar depends on its layout, so that choice always is.
export function withParts(stored, patch, usual = {}) {
  const next = Object.entries({ ...resolveParts(stored), ...patch });
  return resolveParts(Object.fromEntries(next.filter(([name, shown]) => name === "buy_bar" || shown !== (usual[name] ?? true))));
}

export const phoneParts = (theme, phone) => ({ ...resolveParts(theme?.parts), ...resolveParts(phone?.parts) });
export const partLines = (stored) => Object.entries(resolveParts(stored)).map(([name, shown]) => `${PARTS[name].label} ${shown ? "shown" : "hidden"}`);

const MARKED_BY = {
  cover: ["[data-cover-box]"],
  icons: [':is(h2, [data-text="cards"], [data-text="tickets-details"]) > svg', '[data-text="facts"] svg', '[data-text="rows"] span > svg', '[data-part="icons"]'],
  numbers: [".ev-hl-num"],
};

function partRule(page, name) {
  const on = `[data-page="${page}"][data-page]`;
  // The list beside the map takes the whole row once the map is gone.
  if (name === "map") return `${on} [data-part="map"]{display:none!important}${on} [data-map-row]{grid-template-columns:minmax(0,1fr)!important}`;
  if (name === "motion") return `${on} *,${on} *::before,${on} *::after{animation:none!important;transition:none!important}`;
  return `${(MARKED_BY[name] ?? [`[data-part="${name}"]`]).map((selector) => `${on} ${selector}`).join(",")}{display:none!important}`;
}

// ---- The cover

export const COVER_SHAPES = [
  { key: "strip", label: "Strip", css: "4 / 1" },
  { key: "wide", label: "Wide", css: "21 / 9" },
  { key: "photo", label: "Photo", css: "3 / 2" },
  { key: "square", label: "Square", css: "1 / 1" },
  { key: "tall", label: "Tall", css: "4 / 5" },
  { key: "whole", label: "Whole Picture" },
];
export const COVER_FOCUS = [
  { key: 0, label: "Top" },
  { key: 50, label: "Middle" },
  { key: 100, label: "Bottom" },
];
// The cover fills the screen or a tile here, so it has no shape of its own.
export const FILLED_COVERS = new Set(["agenda", "bento", "gallery", "glass", "landing", "split", "spotlight"]);
// The title is written on the picture here, so the picture can't get brighter than this lets it.
const TITLE_ON_COVER = new Set(["agenda", "bento", "glass", "landing", "split", "spotlight"]);
export const LEAST_DARK = 30;
export const MOST_DARK = 90;
export const titleOnCover = ({ layout, hero } = {}) => TITLE_ON_COVER.has(layout) || (hero === "banner" && (layout || "classic") === "classic");
// A cover with the title on it, or one that fills a tile, can't be left out.
export const coverCanGo = (place = {}) => !FILLED_COVERS.has(place.layout) && !titleOnCover(place);

const percent = (value, most = 100) => (Number.isInteger(value) && value >= 0 && value <= most ? value : undefined);

export function resolveCover(stored) {
  const from = isObject(stored) ? stored : {};
  const out = { shape: keysOf(COVER_SHAPES).includes(from.shape) ? from.shape : undefined, focus: percent(from.focus), darkness: percent(from.darkness, MOST_DARK) };
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value !== undefined));
}

export const coverLines = (stored) => {
  const { shape, focus, darkness } = resolveCover(stored);
  return [
    shape && `Cover shape: ${labelOf(COVER_SHAPES, shape)}`,
    focus !== undefined && `Cover focus: ${COVER_FOCUS.find((item) => item.key === focus)?.label ?? `${focus}% down`}`,
    darkness !== undefined && `Cover darkness: ${darkness}%`,
  ].filter(Boolean);
};

function coverRule(page, stored, { onCover, shaped = true }) {
  const on = `[data-page="${page}"][data-page]`;
  const { shape, focus, darkness } = resolveCover(stored);
  const dark = darkness === undefined ? undefined : onCover ? Math.max(darkness, LEAST_DARK) : darkness;
  const ratio = COVER_SHAPES.find((item) => item.key === shape)?.css;
  return [
    focus !== undefined && `${on} [data-cover]{object-position:50% ${focus}%}`,
    // One even layer takes the place of the layout's own, so the number means the same everywhere.
    dark !== undefined && `${on} [data-cover]{filter:brightness(${(100 - dark) / 100})}${on} [data-cover-shade]{display:none}`,
    shaped && ratio && `${on} [data-cover-box]{aspect-ratio:${ratio};max-height:85vh}`,
    shaped && shape === "whole" && `${on} [data-cover-box]{aspect-ratio:auto;height:auto}${on} [data-cover-box] [data-cover]{height:auto;max-height:85vh;object-fit:contain}`,
  ].filter(Boolean).join("");
}

// ---- Single sections

export const SECTION_FILLS = [
  { key: "plain", label: "Plain" },
  { key: "shaded", label: "Shaded" },
  { key: "brand", label: "Brand Color" },
];
// `by` is how many pixels are added to the room a section has anyway.
export const SECTION_SPACES = [
  { key: "less", label: "Less", by: -24 },
  { key: "normal", label: "Normal", by: 0 },
  { key: "more", label: "More", by: 40 },
  { key: "most", label: "Most", by: 88 },
];
export const FOLDING_SECTIONS = new Set(["about", "expect", "schedule", "guests", "location", "faq"]);
export const LINES = { min: 3, max: 30 };
export const cleanSpace = (value) => (value !== "normal" && keysOf(SECTION_SPACES).includes(value) ? value : undefined);
export const fillFits = (value) => keysOf(SECTION_FILLS).includes(value) || HEX.test(value);

function cleanSection(type, from) {
  if (!isObject(from)) return {};
  const out = {
    background: fillFits(from.background) && from.background !== "plain" ? from.background : undefined,
    closed: from.closed === true && FOLDING_SECTIONS.has(type) ? true : undefined,
    lines: type === "about" && Number.isInteger(from.lines) && from.lines >= LINES.min && from.lines <= LINES.max ? from.lines : undefined,
    above: cleanSpace(from.above),
    below: cleanSpace(from.below),
    only: from.only === "phone" ? "phone" : undefined,
  };
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value !== undefined));
}

export function resolveSections(stored) {
  return Object.fromEntries(Object.entries(isObject(stored) ? stored : {}).map(([type, value]) => [type, cleanSection(type, value)]).filter(([, value]) => Object.keys(value).length));
}
export const withSection = (stored, type, patch) => resolveSections({ ...resolveSections(stored), [type]: { ...resolveSections(stored)[type], ...patch } });

export const sectionLines = (stored, nameOf = (type) => type) =>
  Object.entries(resolveSections(stored)).flatMap(([type, { background, closed, lines, above, below, only }]) => [
    background && `${nameOf(type)} background: ${labelOf(SECTION_FILLS, background)}`,
    closed && `${nameOf(type)} starts folded`,
    lines && `${nameOf(type)}: first ${lines} lines, then Show More`,
    above && `Space above ${nameOf(type)}: ${labelOf(SECTION_SPACES, above)}`,
    below && `Space below ${nameOf(type)}: ${labelOf(SECTION_SPACES, below)}`,
    only && `${nameOf(type)} shows only on phones`,
  ].filter(Boolean));

export const spaceOf = (key) => SECTION_SPACES.find((item) => item.key === key)?.by ?? 0;

// ---- Everything above as style rules

export function lookCss({ theme, phone = {}, layout, phoneLayout }) {
  const background = theme?.colors?.bg;
  const place = { layout, hero: theme?.hero };
  const onCover = titleOnCover(place);
  const phoneOnCover = TITLE_ON_COVER.has(phoneLayout || layout);
  const styles = resolveStyles(theme?.textStyles);
  const onPhone = resolveStyles(Object.fromEntries(Object.keys(TEXTS).map((name) => [name, { ...styles[name], ...resolveStyles(phone.textStyles)[name] }])));
  // A phone's own title alignment is set on the title itself.
  if (phone.titleAlign && onPhone.title) delete onPhone.title.align;
  const rules = (page, set, onCover) => Object.entries(set).map(([name, style]) => styleRule(page, name, style, onCover && OVER_COVER.has(name) ? "" : background)).join("");
  const hidden = (page, parts) => Object.entries(parts).filter(([name, shown]) => !shown && name !== "mode_switch" && (name !== "cover" || (page === "computer" && coverCanGo(place)))).map(([name]) => partRule(page, name)).join("");
  // A phone with its own picture or focus keeps those, and its shape is always its own.
  const { focus, ...cover } = resolveCover(theme?.coverLook);
  const phoneCover = phone.coverFocus || phone.coverUrl || focus === undefined ? cover : { ...cover, focus };
  const shadow = ELEVATIONS.find((item) => item.key === theme?.cardShadow && item.key !== "flat")?.value;
  return [
    shadow && `[data-card],[data-cards]>section{box-shadow:${shadow}}`,
    rules("computer", styles, onCover),
    hidden("computer", resolveParts(theme?.parts)),
    coverRule("computer", theme?.coverLook, { onCover }),
    rules("phone", onPhone, phoneOnCover),
    hidden("phone", phoneParts(theme, phone)),
    coverRule("phone", phoneCover, { onCover: phoneOnCover, shaped: false }),
  ].filter(Boolean).join("");
}
