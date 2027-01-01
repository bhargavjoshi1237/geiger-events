import { resolveParts, withParts, withStyles } from "../events/page_look.js";
import { ALWAYS_SHOWN, COUNTS, FOLDS, MOST_FIRST, PHONE_SETTINGS, phoneKey, phoneLines, resolvePhone, withPhone, withPhoneSection } from "../events/phone_design.js";
import { phoneSequence } from "../events/phone_layout.js";
import { PHONE_OWN, TEXTS, resolveSizes, textNames, withSizes } from "../events/text_sizes.js";
import { defaultPageDesign } from "../../components/internal/screens/events/page_block_library.js";
import { currentDesign, sectionName } from "./design.js";
import { diffParts, same } from "./edits.js";
import { refuse } from "./refuse.js";
import { changedLines } from "./line_diff.js";
import { SECTION_LOOK, STYLES_SCHEMA, checkFill, checkStyles, partsSchema } from "./look.js";
import { SIZES_SCHEMA, checkSizes } from "./sizes.js";

// What the event page does differently on phones. The same settings as the Phone tab in Page design, under names a model reads easily.

const PATH = ["metadata", "pageDesign"];
const snake = (key) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
// Pictures are the person's to add, so the assistant can only take the phone's own one away again.
const SETTINGS = Object.entries(PHONE_SETTINGS).filter(([key]) => key !== "coverUrl").map(([key, setting]) => ({ key, name: snake(key), ...setting }));
const keysOf = (options) => options.map((option) => option.key);
const RESET = ["all", ...Object.keys(PHONE_SETTINGS).map(snake), "text_sizes", "text_styles", "parts", "order", "sections"];

const SAYS = {
  title: "A shorter title. The full name stays everywhere else.",
  titleSize: "Percent of the usual title size.",
  hero: "Only for the classic, anchored and appshell layouts.",
  facts: "How date and place sit under the title.",
  address: "The address under the venue at the top. Only phones change; the event keeps its address.",
  cover: "False hides the cover picture.",
  tagline: "False hides the tagline.",
  host: "False hides who hosts it.",
  headingSize: "Percent of the usual size of section headings.",
  tickets: "How tickets are listed.",
};

function schemaOf({ key, type, label, options, min, max }) {
  const description = SAYS[key] || `${label}.`;
  if (type === "pick") return { type: "string", enum: keysOf(options), description };
  if (type === "percent") return { type: "integer", description: `${description} ${min} to ${max}, 100 is usual.` };
  return type === "text" ? { type: "string", maxLength: max, description } : { type: "boolean", description };
}

export const PHONE_SCHEMA = {
  ...Object.fromEntries(SETTINGS.map((setting) => [setting.name, schemaOf(setting)])),
  text_sizes: SIZES_SCHEMA,
  text_styles: { type: "object", description: "How single texts are written on phones, in the same way as in update_design. The title's side is title_align." },
  parts: partsSchema("phone"),
  order: { type: "array", items: { type: "string" }, description: "Sections from first to last, with tickets and gallery. Ones left out follow in their present order." },
  sections: {
    type: "array",
    description: "Settings for single sections.",
    items: {
      type: "object",
      properties: {
        section: { type: "string", description: "Such as faq." },
        show: { type: "boolean", description: "False hides it on phones." },
        closed: { type: "boolean", description: "True shows only its heading until it is tapped." },
        first: { type: "integer", description: "How many show before Show more. 0 shows all. For expect, schedule and faq." },
        background: SECTION_LOOK.background,
        above: SECTION_LOOK.above,
        below: SECTION_LOOK.below,
      },
      required: ["section"],
      additionalProperties: false,
    },
  },
  reset: { type: "array", items: { type: "string", enum: RESET }, description: "What should follow the computer page again." },
};

// The page's sections by the names a phone knows them by.
function sectionsOf(design) {
  const types = design.blocks.map(phoneKey);
  return [...new Set([...types, "infographics", "gallery", "tickets"])];
}

// The ticket card is "register" on the computer page.
const named = (key) => (key === "register" ? "tickets" : key);

function known(sections, key) {
  if (!sections.includes(named(key))) throw refuse(`Phones have no "${key}" section here. They have: ${sections.join(", ")}.`);
  return named(key);
}

function sectionPatch(key, { show, closed, first, background, above, below }) {
  checkFill(background);
  if (show === false && ALWAYS_SHOWN.has(key)) throw refuse("The tickets always show.");
  if (closed && !FOLDS.has(key)) throw refuse(`${key} can't start closed. These can: ${[...FOLDS].join(", ")}.`);
  if (first !== undefined && !COUNTS.has(key)) throw refuse(`first only works for ${[...COUNTS].join(", ")}.`);
  if (first !== undefined && (first < 0 || first > MOST_FIRST)) throw refuse(`first must be 0 to ${MOST_FIRST}.`);
  return Object.fromEntries(Object.entries({ show, closed, first, background, above, below }).filter(([, value]) => value !== undefined));
}

export function planPhone(row, input) {
  if (!Object.keys(input).length) throw refuse("Say what phones should do differently, or what to reset.");
  const { design, theme, built } = currentDesign(row);
  if (built) throw refuse("This page was built by hand in the page builder, so its phone version is changed there. Open Page design for the person.");
  const sections = sectionsOf(design);
  const before = resolvePhone(design.phone);
  const reset = input.reset || [];

  let phone = reset.includes("all") ? {} : withPhone(before, Object.fromEntries([...Object.keys(PHONE_SETTINGS), "textSizes", "textStyles", "parts", "order", "sections"].filter((key) => reset.includes(snake(key))).map((key) => [key, undefined])));
  const sizes = checkSizes(input.text_sizes, [...Object.keys(PHONE_OWN), ...textNames("phone")]);
  const fitted = Object.fromEntries(Object.entries(PHONE_OWN).filter(([name]) => sizes[name] !== undefined).map(([name, key]) => [snake(key), sizes[name]]));
  for (const { key, name, type, min, max } of SETTINGS) {
    const value = input[name] ?? fitted[name];
    if (value === undefined) continue;
    if (type === "percent" && (value < min || value > max)) throw refuse(`${name} must be ${min} to ${max}.`);
    // The computer page's own layout is what phones use anyway.
    phone = withPhone(phone, { [key]: key === "layout" && value === (theme.layout || "classic") ? undefined : value });
  }
  // The standard page ignores the theme, so its phones start from the usual sizes.
  const usual = design.mode === "standard" ? {} : resolveSizes(theme.textSizes);
  if (input.text_sizes) phone = withPhone(phone, { textSizes: withSizes(phone.textSizes, sizes, "phone", usual) });
  if (input.text_styles) {
    checkStyles(input.text_styles, [...Object.keys(PHONE_OWN), ...textNames("phone")], design.mode === "standard" ? "" : theme.colors.bg, true);
    if (input.text_styles.title?.align) throw refuse("On phones the title's side is title_align.");
    phone = withPhone(phone, { textStyles: withStyles(phone.textStyles, input.text_styles) });
  }
  if (input.parts) phone = withPhone(phone, { parts: withParts(phone.parts, input.parts, design.mode === "standard" ? {} : resolveParts(theme.parts)) });
  if (input.order) {
    const first = input.order.map((key) => known(sections, key));
    const page = [...design.blocks.filter((block) => block.visible !== false), { id: "infographics", type: "infographics" }];
    const now = phoneSequence(page, { layout: phone.layout || theme.layout, order: phone.order, gallery: true }).map(phoneKey);
    phone = withPhone(phone, { order: [...first, ...now] });
  }
  for (const { section, ...patch } of input.sections || []) {
    const key = known(sections, section);
    phone = withPhoneSection(phone, key, sectionPatch(key, patch));
  }

  const nameOf = (key) => sectionName(design, key);
  const about = {
    target: "phone", title: "Phone page", section: "design",
    lines: changedLines(phoneLines(before, nameOf), phoneLines(phone, nameOf), "same as the computer page").map((text) => ({ text })),
    notes: ["Only phones changed. The computer page is as it was."],
  };
  if (same(before, phone)) return { ...about, notes: [], edits: [] };
  const stored = row.metadata?.pageDesign;
  if (!stored || typeof stored !== "object") return { ...about, edits: [{ path: PATH, value: { ...defaultPageDesign(), phone } }] };
  return { ...about, edits: diffParts([...PATH, "phone"], stored.phone, phone, ["sections", "textSizes", "textStyles", "parts"]) };
}

export function phoneOptions() {
  const pairs = (options) => options.map((option) => `${option.key} (${option.label})`).join(", ");
  const picks = SETTINGS.filter((setting) => setting.type === "pick" && !["layout", "hero"].includes(setting.key));
  return [
    "Phone page: what the page does differently on phones. Changed with update_phone; anything not set follows the computer page.",
    ...picks.map((setting) => `  ${setting.name}: ${pairs(setting.options)}`),
    "  layout: the same layouts as the computer page. Also title, title_size, heading_size, buy_label, cover, tagline, host, guest_bios, order, text_styles and parts as on the computer page, and per section: show, closed, first, background, above, below.",
    `  text_sizes: ${[...Object.keys(PHONE_OWN), ...textNames("phone")].map((name) => `${name} (${TEXTS[name]})`).join(", ")}`,
  ].join("\n");
}
