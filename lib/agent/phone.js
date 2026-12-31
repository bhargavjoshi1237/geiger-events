import { ALWAYS_SHOWN, COUNTS, FOLDS, MOST_FIRST, PHONE_SETTINGS, SECTION_BACKGROUNDS, phoneKey, phoneLines, resolvePhone, withPhone, withPhoneSection } from "../events/phone_design.js";
import { phoneSequence } from "../events/phone_layout.js";
import { defaultPageDesign } from "../../components/internal/screens/events/page_block_library.js";
import { currentDesign, sectionName } from "./design.js";
import { diffObject, same } from "./edits.js";
import { refuse } from "./refuse.js";

// What the event page does differently on phones. The same settings as the Phone tab in Page design, under names a model reads easily.

const PATH = ["metadata", "pageDesign"];
const snake = (key) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
// Pictures are the person's to add, so the assistant can only take the phone's own one away again.
const SETTINGS = Object.entries(PHONE_SETTINGS).filter(([key]) => key !== "coverUrl").map(([key, setting]) => ({ key, name: snake(key), ...setting }));
const keysOf = (options) => options.map((option) => option.key);
const RESET = ["all", ...Object.keys(PHONE_SETTINGS).map(snake), "order", "sections"];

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
        background: { type: "string", enum: keysOf(SECTION_BACKGROUNDS), description: "Its background." },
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

function sectionPatch(key, { show, closed, first, background }) {
  if (show === false && ALWAYS_SHOWN.has(key)) throw refuse("The tickets always show.");
  if (closed && !FOLDS.has(key)) throw refuse(`${key} can't start closed. These can: ${[...FOLDS].join(", ")}.`);
  if (first !== undefined && !COUNTS.has(key)) throw refuse(`first only works for ${[...COUNTS].join(", ")}.`);
  if (first !== undefined && (first < 0 || first > MOST_FIRST)) throw refuse(`first must be 0 to ${MOST_FIRST}.`);
  return Object.fromEntries(Object.entries({ show, closed, first, background }).filter(([, value]) => value !== undefined));
}

// What a line is about, so a newer one about the same thing takes its place.
const subject = (line) => line.replace(/: .*$/, "").replace(/ hidden$/, "|shown").replace(/ starts folded$/, "|starts open");
// Orders are long, so those only say what they are now.
const withWas = (line, was) => (was?.includes(": ") && !was.startsWith("Order: ") ? `${line} (was ${was.slice(was.indexOf(": ") + 2)})` : line);
// A line that is gone went back to the computer page.
const undoneLine = (line) => (subject(line).includes("|") ? subject(line).replace("|", " ") : `${subject(line)}: same as the computer page`);

export function planPhone(row, input) {
  if (!Object.keys(input).length) throw refuse("Say what phones should do differently, or what to reset.");
  const { design, theme, built } = currentDesign(row);
  if (built) throw refuse("This page was built by hand in the page builder, so its phone version is changed there. Open Page design for the person.");
  const sections = sectionsOf(design);
  const before = resolvePhone(design.phone);
  const reset = input.reset || [];

  let phone = reset.includes("all") ? {} : withPhone(before, Object.fromEntries([...Object.keys(PHONE_SETTINGS), "order", "sections"].filter((key) => reset.includes(snake(key))).map((key) => [key, undefined])));
  for (const { key, name, type, min, max } of SETTINGS) {
    const value = input[name];
    if (value === undefined) continue;
    if (type === "percent" && (value < min || value > max)) throw refuse(`${name} must be ${min} to ${max}.`);
    // The computer page's own layout is what phones use anyway.
    phone = withPhone(phone, { [key]: key === "layout" && value === (theme.layout || "classic") ? undefined : value });
  }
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
  const [old, now] = [phoneLines(before, nameOf), phoneLines(phone, nameOf)];
  const back = old.filter((line) => !now.some((other) => subject(other) === subject(line))).map(undoneLine);
  const about = {
    target: "phone", title: "Phone page", section: "design",
    lines: [...now.filter((line) => !old.includes(line)).map((line) => withWas(line, old.find((other) => subject(other) === subject(line)))), ...back].map((text) => ({ text })),
    notes: ["Only phones changed. The computer page is as it was."],
  };
  if (same(before, phone)) return { ...about, notes: [], edits: [] };
  const stored = row.metadata?.pageDesign;
  if (!stored || typeof stored !== "object") return { ...about, edits: [{ path: PATH, value: { ...defaultPageDesign(), phone } }] };
  const at = [...PATH, "phone"];
  // Setting by setting, so a later change to one doesn't block undoing another.
  const edits = diffObject(at, stored.phone, phone).flatMap((edit) => (edit.path.at(-1) === "sections" && stored.phone.sections && phone.sections ? diffObject(edit.path, stored.phone.sections, phone.sections) : [edit]));
  return { ...about, edits };
}

export function phoneOptions() {
  const pairs = (options) => options.map((option) => `${option.key} (${option.label})`).join(", ");
  const picks = SETTINGS.filter((setting) => setting.type === "pick" && !["layout", "hero"].includes(setting.key));
  return [
    "Phone page: what the page does differently on phones. Changed with update_phone; anything not set follows the computer page.",
    ...picks.map((setting) => `  ${setting.name}: ${pairs(setting.options)}`),
    "  layout: the same layouts as the computer page. Also title, title_size, heading_size, buy_label, cover, tagline, host, guest_bios, order, and per section: show, closed, first, background.",
  ].join("\n");
}
