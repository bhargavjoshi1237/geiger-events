import { ctaHref } from "../events/ctas.js";
import {
  BAR_LAYOUTS, COVER_SHAPES, FILLED_COVERS, FOLDING_SECTIONS, LEAST_DARK, LINES, MARK_STYLES, MAX_MARK, MOST_DARK, PARTS, SECTION_FILLS, SECTION_SPACES, TEXT_ALIGNS, TEXT_CASES, TEXT_COLORS, TEXT_SPACINGS,
  TEXT_STYLE, TEXT_WEIGHTS, coverCanGo, coverLines, fillFits, partLines, partNames, resolveCover, resolveMark, sectionLines, styleFits, styleLines, titleOnCover, withParts, withSection, withStyles,
} from "../events/page_look.js";
import { TEXTS, textNames } from "../events/text_sizes.js";
import { DENSITIES, ELEVATIONS, FONT_OPTIONS, FONT_SCALES, HEADING_WEIGHTS, HERO_STYLES, LOGO_HEIGHTS, PAGE_LAYOUTS, SIDEBAR_SIDES, WIDTHS, contrast } from "../events/theme.js";
import { refuse } from "./refuse.js";

// The finer look of the page as the assistant sets it: single texts, small parts, the cover, single sections, and the theme's smaller choices.

const HEX = /^#[0-9a-f]{6}$/i;
const keysOf = (list) => list.map((item) => item.key);
const labelOf = (list, key) => list.find((item) => item.key === key)?.label ?? key;
const object = (properties, description) => ({ type: "object", properties, additionalProperties: false, ...(description ? { description } : {}) });
const pick = (options, description) => ({ type: "string", enum: keysOf(options), ...(description ? { description } : {}) });
const text = (description, more) => ({ type: "string", description, ...more });
const onOff = (description) => ({ type: "boolean", description });
const layoutName = (layout) => labelOf(PAGE_LAYOUTS, layout || "classic");
const layoutsBut = (set) => PAGE_LAYOUTS.filter((layout) => !set.has(layout.key)).map((layout) => layout.key).join(", ");

// ---- Smaller choices of the theme, each with how it is read from and written to it

const CASES = [{ key: "normal", label: "As Written" }, { key: "upper", label: "Capitals" }];
const TRACKING = [{ key: "tight", label: "Tight", value: -0.03 }, { key: "normal", label: "Normal", value: 0 }, { key: "wide", label: "Wide", value: 0.08 }];
const BORDERS = [{ key: "none", label: "None", value: 0 }, { key: "thin", label: "Thin", value: 1 }, { key: "medium", label: "Medium", value: 2 }];
const BUTTON_CORNERS = [{ key: "sharp", label: "Sharp", value: 0 }, { key: "rounded", label: "Rounded", value: 12 }, { key: "pill", label: "Pill", value: 48 }];
const BUTTON_WEIGHTS = [{ key: "normal", label: "Normal", value: "400" }, { key: "medium", label: "Medium", value: "500" }, { key: "semibold", label: "Semibold", value: "600" }, { key: "bold", label: "Bold", value: "700" }];
const LOGO_SIZES = LOGO_HEIGHTS.map(({ key, label }) => ({ key: label.toLowerCase(), label, value: key }));
const PAINTS = [{ key: "surface", label: "Plain" }, { key: "gradient", label: "Gradient" }];

const own = (key, label, options, says, more) => ({ key, label, options, says, read: (theme) => theme[key], write: (theme, value) => ({ ...theme, [key]: value }), ...more });
// A setting stored as a number or a weight, offered by name.
const byValue = (key, label, options, says, more) => own(key, label, options, says, { read: (theme) => options.find((item) => item.value === theme[key])?.key, write: (theme, value) => ({ ...theme, [key]: options.find((item) => item.key === value).value }), ...more });
const upper = (key, label, says) => own(key, label, CASES, says, { read: (theme) => (theme[key] ? "upper" : "normal"), write: (theme, value) => ({ ...theme, [key]: value === "upper" }) });

// Only these take their top, their width, their spacing or their ticket side from the theme.
const HERO_LAYOUTS = ["classic", "anchored", "appshell"];
const OWN_WIDTH = new Set(["anchored", "glass", "magazine", "stack"]);
const OWN_SPACING = new Set(["bento", "landing", "luma", "marquee", "poster", "showcase", "stack", "zigzag"]);
const only = (layouts, what) => (layout) => !layouts.includes(layout) && `The ${layoutName(layout)} layout has its own ${what}. It can be chosen in: ${layouts.join(", ")}.`;
const not = (layouts, what, instead = "") => (layout) => layouts.has(layout) && `The ${layoutName(layout)} layout has its own ${what}.${instead}`;

export const FINE = {
  heading_weight: own("headingWeight", "Heading weight", HEADING_WEIGHTS, "How bold headings are."),
  heading_case: upper("headingUpper", "Heading letters", "Headings in capitals or as written."),
  heading_spacing: byValue("headingTracking", "Heading letter spacing", TRACKING, "Space between the letters of headings.", { read: (theme) => TRACKING.find((item) => item.value === (Number(theme.headingTracking) || 0))?.key }),
  text_scale: { label: "All text", options: FONT_SCALES, says: "Size of all text at once.", read: (theme) => theme.font.scale, write: (theme, value) => ({ ...theme, font: { ...theme.font, scale: value } }) },
  hero: own("hero", "Top of the page", HERO_STYLES, `How the top is arranged. Only for the ${HERO_LAYOUTS.join(", ")} layouts.`, { refuses: only(HERO_LAYOUTS, "top") }),
  ticket_side: own("sidebar", "Ticket side", SIDEBAR_SIDES, "Side the ticket column is on. Only for the classic layout.", { refuses: only(["classic"], "place for the tickets") }),
  width: own("width", "Content width", WIDTHS, "How wide the content is on computers.", { refuses: not(OWN_WIDTH, "width") }),
  spacing: own("density", "Spacing", DENSITIES, "Room between all sections.", { refuses: not(OWN_SPACING, "spacing", " Use above and below on single sections instead.") }),
  borders: byValue("borderWidth", "Lines and borders", BORDERS, "How heavy lines and borders are."),
  shadow: own("cardShadow", "Card shadow", ELEVATIONS, "Shadow under cards.", { read: (theme) => theme.cardShadow || "flat" }),
  button_corners: byValue("buttonRadiusPx", "Button corners", BUTTON_CORNERS, "Corners of buttons only."),
  button_weight: byValue("buttonWeight", "Button text", BUTTON_WEIGHTS, "How bold the text on buttons is."),
  button_case: upper("buttonUpper", "Button letters", "Button text in capitals or as written."),
  logo_size: { label: "Logo size", options: LOGO_SIZES, says: "Size of the logo at the top.", read: (theme) => LOGO_SIZES.find((item) => item.value === Number(theme.logo?.height))?.key, write: (theme, value) => ({ ...theme, logo: { ...theme.logo, height: LOGO_SIZES.find((item) => item.key === value).value } }) },
  background_style: { label: "Background style", options: PAINTS, says: "surface is one even colour, gradient fades from the accent. Either one takes away a background picture.", read: (theme) => theme.background?.type, write: (theme, value) => ({ ...theme, background: { ...theme.background, type: value } }) },
};

// The palette one by one. Background and accent have their own fields.
export const COLOURS = { text: ["text", "Text colour"], muted: ["muted", "Lighter text colour"], card: ["surface", "Card colour"], border: ["border", "Line colour"], link: ["link", "Link colour"], button_text: ["brandText", "Button text colour"], highlight: ["accent", "Highlight colour"] };

// ---- What the tools take

const names = (list) => list.map((name) => `${name} (${TEXTS[name]})`).join(", ");
export const STYLES_SCHEMA = {
  type: "object",
  description: `How single texts are written, by the same names as text_sizes, such as {"title": {"align": "center"}, "facts": {"color": "accent"}}. Each can have color (${keysOf(TEXT_COLORS).join(", ")} or hex), weight (${keysOf(TEXT_WEIGHTS).join(", ")}), italic (true or false), case (${keysOf(TEXT_CASES).join(", ")}), spacing (${keysOf(TEXT_SPACINGS).join(", ")}) and align (${keysOf(TEXT_ALIGNS).join(", ")}; only ${TEXT_STYLE.align.only.join(", ")}). title also has font (${keysOf(FONT_OPTIONS).join(", ")}). Null puts a text, or one setting of it, back.`,
};
const space = (where) => pick(SECTION_SPACES, `Room ${where} it.`);
export const SECTION_LOOK = {
  background: text(`${keysOf(SECTION_FILLS).join(", ")} or any hex colour. Its text colours follow.`),
  closed: onOff("True shows only its heading until it is opened."),
  above: space("above"),
  below: space("below"),
};
export const partsSchema = (page) => object(Object.fromEntries(partNames(page).map((name) => [name, onOff(PARTS[name].label)])), "Small parts to show (true) or leave out (false). Prices, fees and the ticket card always show.");

export const LOOK_SCHEMA = {
  ...Object.fromEntries(Object.entries(FINE).map(([name, { options, says }]) => [name, pick(options, says)])),
  colours: object(Object.fromEntries(Object.entries(COLOURS).map(([name, [, label]]) => [name, text(label)])), "Single colours as hex. background already sets all of these to match, so use this only to change one."),
  opens_in: { type: "string", enum: ["light", "dark", "auto"], description: "The colours the page opens in. auto follows the visitor's device." },
  text_styles: STYLES_SCHEMA,
  title_mark: object({ text: text("The words, exactly as in the event's name. Empty removes it.", { maxLength: MAX_MARK }), style: pick(MARK_STYLES) }, "A few words of the title that stand out."),
  parts: partsSchema("computer"),
  cover: object({
    shape: pick(COVER_SHAPES, "Its shape on computers. whole shows the picture uncut. Phones have cover_shape in update_phone."),
    focus: { type: "integer", description: "Which part stays when it is cut: 0 is the top, 50 the middle, 100 the bottom." },
    darkness: { type: "integer", description: `How dark it is, 0 to ${MOST_DARK}. Raise it when text on the cover is hard to read.` },
  }, "The cover picture."),
  sections: {
    type: "array",
    description: "The look of single sections on computers. Phones have their own in update_phone.",
    items: {
      type: "object",
      properties: {
        section: text("Such as faq."),
        ...SECTION_LOOK,
        lines: { type: "integer", description: `For about: how many lines show before Show More, ${LINES.min} to ${LINES.max}.` },
        only: { type: "string", enum: ["computer", "phone", "both"], description: "Where it shows." },
      },
      required: ["section"],
      additionalProperties: false,
    },
  },
  header: object({
    show: onOff("False removes the top bar."),
    links: { type: "array", maxItems: 8, items: object({ label: text("Words."), url: text("Address, or #sec- and a section such as #sec-schedule.") }), description: "All its links from left to right, in place of the present ones." },
    button: object({ label: text("Words. Empty removes the button."), url: text("Address, or #tickets.") }),
    align: { type: "string", enum: ["left", "center"] },
    sticky: onOff("True keeps it on screen while scrolling."),
    background: text("Hex colour. Empty removes it."),
    line: onOff("The line under it."),
  }, "The bar at the top of the page."),
  footer: object({
    text: text("A line of text.", { maxLength: 400 }),
    links: { type: "array", maxItems: 12, items: object({ label: text("Words."), url: text("Address.") }), description: "All its links, in place of the present ones." },
    background: text("Hex colour. Empty removes it."),
    geiger_line: onOff("The line that says the page is made with Geiger Events."),
  }, "The bottom of the page."),
};

// ---- Checks shared by both pages

const listed = (list) => list.join(", ");

export function checkStyles(styles, allowed, background, onCover) {
  for (const [name, style] of Object.entries(styles || {})) {
    if (!allowed.includes(name)) throw refuse(`text_styles has no "${name}". It has: ${names(allowed)}.`);
    if (style === null) continue;
    if (typeof style !== "object" || Array.isArray(style)) throw refuse(`${name} in text_styles takes settings, such as {"${name}": {"weight": "bold"}}.`);
    for (const [key, value] of Object.entries(style)) {
      const setting = TEXT_STYLE[key];
      if (!setting) throw refuse(`${name} has no "${key}". A text can have: ${listed(Object.keys(TEXT_STYLE))}.`);
      if (setting.only && !setting.only.includes(name)) throw refuse(`${key} only works for: ${listed(setting.only)}.`);
      if (setting.never?.includes(name)) throw refuse(`${name} takes its colour from the button. Use button_text in colours.`);
      if (value !== null && !styleFits(name, key, value)) throw refuse(`${key} must be ${key === "italic" ? "true or false" : `one of: ${listed(keysOf(setting.options))}${key === "color" ? ", or a hex colour" : ""}`}.`);
      if (key === "color" && HEX.test(value) && HEX.test(background) && !(onCover && ["title", "tagline", "facts", "facts-details", "tags"].includes(name)) && contrast(value, background) < 1.8) throw refuse(`${value} can't be read on this page's background ${background}. Choose a colour further from it.`);
    }
  }
  return styles;
}

export function checkFill(background) {
  if (background !== undefined && !fillFits(background)) throw refuse(`background must be ${listed(keysOf(SECTION_FILLS))} or a hex colour such as #0ea5e9.`);
}

const hexOr = (value, name) => {
  if (value && !HEX.test(value)) throw refuse(`${name} must be a hex colour such as #0ea5e9.`);
  return value ? value.toLowerCase() : "";
};

function checkLinks(links, where) {
  return links.map(({ label, url }) => {
    if (!label?.trim() || !url?.trim()) throw refuse(`Every link in the ${where} needs a label and a url.`);
    if (!ctaHref(url)) throw refuse(`"${url}" isn't a link that can be opened.`);
    return { label: label.trim(), url: url.trim() };
  });
}

// ---- The look with the asked changes

const filled = (patch) => Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));

export function nextLook(theme, input, { event = {}, known = [] } = {}) {
  let next = theme;
  const layout = next.layout || "classic";
  for (const [name, { refuses, write }] of Object.entries(FINE)) {
    if (input[name] === undefined) continue;
    const why = refuses?.(layout);
    if (why) throw refuse(why);
    next = write(next, input[name]);
  }
  if (input.colours) {
    const colours = Object.entries(input.colours).map(([name, value]) => [COLOURS[name][0], hexOr(value, name)]);
    next = { ...next, colors: { ...next.colors, ...Object.fromEntries(colours.filter(([key, value]) => value || ["link", "accent"].includes(key))) } };
    const { bg, text: ink } = next.colors;
    if (input.colours.text && HEX.test(bg) && contrast(ink, bg) < 1.8) throw refuse(`Text in ${ink} can't be read on the page's background ${bg}. Choose a colour further from it.`);
  }
  const place = { layout, hero: next.hero };
  if (input.text_styles) next = { ...next, textStyles: withStyles(next.textStyles, checkStyles(input.text_styles, textNames("computer"), next.colors.bg, titleOnCover(place))) };
  if (input.title_mark) {
    const mark = resolveMark({ ...next.titleMark, ...input.title_mark });
    if (mark && input.title_mark.text === undefined && !next.titleMark) throw refuse("Say which words of the title should stand out.");
    if (mark && !String(event.name || "").toLowerCase().includes(mark.text.toLowerCase())) throw refuse(`The event's name is "${event.name}", and "${mark.text}" isn't in it.`);
    next = { ...next, titleMark: mark };
  }
  if (input.parts) {
    if (input.parts.cover === false && !coverCanGo(place)) throw refuse(`The ${layoutName(layout)} layout is built on its cover, so it can't be left out there. Another layout can do without it: ${layoutsBut(FILLED_COVERS)}.`);
    next = { ...next, parts: withParts(next.parts, filled(input.parts)) };
  }
  if (input.cover) {
    const { shape, focus, darkness } = input.cover;
    if (shape && FILLED_COVERS.has(layout)) throw refuse(`In the ${layoutName(layout)} layout the cover fills its place, so it has no shape of its own. It has one in: ${layoutsBut(FILLED_COVERS)}.`);
    if (focus !== undefined && (focus < 0 || focus > 100)) throw refuse("focus must be 0 to 100.");
    const least = titleOnCover(place) ? LEAST_DARK : 0;
    if (darkness !== undefined && (darkness < least || darkness > MOST_DARK)) throw refuse(`darkness must be ${least} to ${MOST_DARK}${least ? " here, because the title is written on the cover" : ""}.`);
    next = { ...next, coverLook: resolveCover({ ...next.coverLook, ...filled(input.cover) }) };
  }
  for (const { section, only: where, ...look } of input.sections || []) {
    if (!known.includes(section)) throw refuse(`There is no "${section}" section here that can have a look of its own. There is: ${listed(known)}.`);
    checkFill(look.background);
    if (look.closed && !FOLDING_SECTIONS.has(section)) throw refuse(`${section} can't start closed. These can: ${listed([...FOLDING_SECTIONS])}.`);
    if (look.lines !== undefined && section !== "about") throw refuse("lines only works for about. Other sections have a display group of their own, such as event.faqDisplay.");
    if (look.lines !== undefined && (look.lines < LINES.min || look.lines > LINES.max)) throw refuse(`lines must be ${LINES.min} to ${LINES.max}.`);
    const only = where === undefined ? {} : { only: where === "phone" ? "phone" : undefined };
    next = { ...next, sections: withSection(next.sections, section, { ...filled(look), ...only }) };
  }
  if (input.header) {
    const { links, button, background, line, ...rest } = input.header;
    const header = { ...next.header, ...filled(rest) };
    if (links) header.links = checkLinks(links, "top bar");
    if (button) header.cta = button.label?.trim() === "" ? { label: "", url: "" } : checkLinks([{ ...header.cta, ...filled(button) }], "top bar")[0];
    if (background !== undefined) header.background = hexOr(background, "background");
    if (line !== undefined) header.border = line;
    // A bar without a colour of its own would let the page show through its links, so it takes the page's.
    if (header.sticky && !HEX.test(header.background || "")) header.background = next.colors.bg;
    next = { ...next, header };
  }
  if (input.footer?.background !== undefined) next = { ...next, footerStyle: { ...next.footerStyle, background: hexOr(input.footer.background, "background"), text: "" } };
  return next;
}

// The footer's words are kept beside the theme, not in it.
export function nextFooter(footer, input) {
  if (!input) return footer;
  const { text: line, links, geiger_line: branding } = input;
  const next = { ...footer, ...filled({ text: line?.trim(), links: links && checkLinks(links, "footer"), showBranding: branding }) };
  return Object.keys(next).length ? next : footer;
}

// ---- In words

const linkWords = (links) => (Array.isArray(links) && links.length ? links.map((link) => link?.label).filter(Boolean).join(", ") : "");

export function lookLines(theme, footer, nameOf) {
  const { header = {} } = theme;
  const mark = resolveMark(theme.titleMark);
  return [
    ...Object.values(FINE).map(({ label, options, read }) => [label, labelOf(options, read(theme))]),
    ...Object.values(COLOURS).map(([key, label]) => [label, theme.colors[key]]),
    ["Top bar", header.show === false ? "off" : "on"],
    ["Top bar links", linkWords(header.links)],
    ["Top bar button", header.cta?.label],
    ["Top bar position", header.align],
    ["Top bar stays on screen", header.sticky ? "yes" : "no"],
    ["Top bar colour", header.background],
    ["Line under the top bar", header.border === false ? "no" : "yes"],
    ["Footer text", footer?.text],
    ["Footer links", linkWords(footer?.links)],
    ["Footer colour", theme.footerStyle?.background],
    ["Geiger line", footer?.showBranding === false ? "hidden" : "shown"],
  ].filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).concat(
    styleLines(theme.textStyles),
    mark ? [`Title words that stand out: ${mark.text}, ${labelOf(MARK_STYLES, mark.style).toLowerCase()}`] : [],
    partLines(theme.parts),
    coverLines(theme.coverLook),
    sectionLines(theme.sections, nameOf),
  );
}

// What was chosen beyond the theme's basics, for reading the design.
export const ownLines = (theme, nameOf) => [...styleLines(theme.textStyles), ...partLines(theme.parts), ...coverLines(theme.coverLook), ...sectionLines(theme.sections, nameOf)];

// What the assistant should know about the look it just set.
export function lookNotes(after, input, { event = {}, phone = {} }) {
  const { bg, text: ink, brand, brandText } = after.colors;
  const layout = after.layout || "classic";
  const hex = (...list) => list.every((value) => HEX.test(value));
  const ownStyles = Object.keys(input.text_styles || {}).filter((name) => phone.textStyles?.[name]);
  const folded = (input.sections || []).filter((item) => item.background || item.closed !== undefined || item.above || item.below || item.lines !== undefined);
  return [
    input.colours && hex(bg, ink) && contrast(bg, ink) < 4.5 && "The text is hard to read on this background. Say so, or choose a colour further from it.",
    input.colours?.button_text && hex(brand, brandText) && contrast(brand, brandText) < 3 && "The words on the buttons are hard to read.",
    input.logo_size && !after.logo?.url && "There is no logo yet, so this shows once the person adds one.",
    input.cover && !event.coverUrl && "There is no cover picture yet, so this shows once there is one.",
    input.cover?.shape && "The shape only changed on computers. Phones have cover_shape in update_phone.",
    input.parts?.buy_bar !== undefined && "Phones always have their own buy bar.",
    input.parts?.buy_bar && BAR_LAYOUTS.has(layout) && "This layout has a buy bar already.",
    folded.length && "These sections only changed on computers. Phones have the same settings in update_phone.",
    ownStyles.length && `Phones keep their own style for: ${ownStyles.join(", ")}.`,
    input.header && after.header?.show !== false && !after.logo?.url && !after.header?.links?.length && !after.header?.cta?.label && "The top bar shows once it has a logo, a link or a button.",
  ].filter(Boolean);
}

export const lookOptions = () => [
  ...Object.entries(FINE).map(([name, { options }]) => `  ${name}: ${keysOf(options).join(", ")}`),
  `  text_styles: ${STYLES_SCHEMA.description}`,
  `  parts: ${partNames("computer").map((name) => `${name} (${PARTS[name].label})`).join(", ")}`,
  `  cover shape: ${keysOf(COVER_SHAPES).join(", ")}; also focus and darkness`,
  "  sections: per section background, closed, above, below, lines and only",
  "  Also colours, opens_in, title_mark, header and footer.",
];
