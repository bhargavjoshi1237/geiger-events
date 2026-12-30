import { defaultPageDesign, getBlockMeta } from "../../components/internal/screens/events/page_block_library.js";
import { BASES, BUTTON_STYLES, FONT_OPTIONS, PAGE_LAYOUTS, RADIUS_OPTIONS, THEME_PRESETS, coloursOnBackground, coloursOnBase, contrast, inkOn, resolveTheme } from "../events/theme.js";
import { phoneLines } from "../events/phone_design.js";
import { diffObject, same } from "./edits.js";
import { refuse } from "./refuse.js";
import { clip } from "./values.js";

// How the event page looks: its layout, colours, fonts and which sections show. Only values the design screen itself offers.

const PATH = ["metadata", "pageDesign"];
const HEX = /^#[0-9a-f]{6}$/i;
const keysOf = (list) => list.map((item) => item.key);
const labelOf = (list, key) => list.find((item) => item.key === key)?.label ?? key;

export const DESIGN = {
  layouts: PAGE_LAYOUTS,
  looks: THEME_PRESETS,
  bases: BASES,
  fonts: FONT_OPTIONS,
  corners: RADIUS_OPTIONS,
  buttons: BUTTON_STYLES,
  sections: [...defaultPageDesign().blocks, ...defaultPageDesign().sidebarBlocks].map((block) => ({ key: block.type, label: getBlockMeta(block.type).label })),
};
export const optionsOf = (name) => keysOf(DESIGN[name]);

// Dark text on a light accent, light text on a dark one.
function textOn(hex) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 140 ? "#161616" : "#ffffff";
}

const PHONE_NAMES = { tickets: "Tickets", gallery: "Gallery", infographics: "Infographics" };
// A section's name as the person sees it, from the name a phone knows it by.
export const sectionName = (design, key) => PHONE_NAMES[key] || getBlockMeta(key)?.label || getBlockMeta(design.blocks.find((block) => block.id === key)?.type)?.label || key;

const builtPage = (design) => design?.mode === "custom" && Boolean(design.tree?.sections?.length);

export function currentDesign(row) {
  const stored = row.metadata?.pageDesign;
  const start = defaultPageDesign();
  const design = { ...start, ...(stored && typeof stored === "object" ? stored : {}) };
  for (const column of ["blocks", "sidebarBlocks"]) if (!Array.isArray(design[column])) design[column] = start[column];
  return { design, theme: resolveTheme(design), built: builtPage(design) };
}

function nextTheme(theme, input) {
  let next = theme;
  const look = THEME_PRESETS.find((preset) => preset.key === input.look);
  // A look sets colours, fonts and shapes; the logo, header and layout stay the event's own.
  if (look) next = { ...next, ...look.theme, colors: { ...next.colors, brandTo: "", brandHover: "", accent: "", link: "", ...look.theme.colors }, font: { ...next.font, headingFamily: "", bodyFamily: "", ...look.theme.font } };
  if (input.base && input.base !== next.base) next = { ...next, base: input.base, colors: coloursOnBase(next.colors, input.base) };
  if (input.background) next = { ...next, base: inkOn(input.background) === "#ffffff" ? "dark" : "light", colors: coloursOnBackground(next.colors, input.background.toLowerCase()), background: { ...next.background, type: "surface" } };
  if (input.accent) next = { ...next, colors: { ...next.colors, brand: input.accent.toLowerCase(), brandText: textOn(input.accent), brandTo: "", brandHover: "" } };
  if (input.heading_font) next = { ...next, font: { ...next.font, heading: input.heading_font, headingFamily: "" } };
  if (input.body_font) next = { ...next, font: { ...next.font, body: input.body_font, bodyFamily: "" } };
  if (input.corners) next = { ...next, radius: input.corners, radiusPx: null, buttonRadiusPx: null };
  if (input.buttons) next = { ...next, button: input.buttons };
  if (input.tagline !== undefined) next = { ...next, tagline: input.tagline.trim() };
  if (input.layout) next = { ...next, layout: input.layout, hero: next.hero === "none" ? "classic" : next.hero };
  return next;
}

// Sections live in two columns and stay in theirs. Listed ones come first, the rest follow, and headings or images in between keep their place.
function arrange(blocks, { show = [], hide = [], order = [] }) {
  const listed = order.map((type) => blocks.find((block) => block.type === type)).filter(Boolean);
  const isSection = (block) => optionsOf("sections").includes(block.type);
  const queue = [...listed, ...blocks.filter((block) => isSection(block) && !listed.includes(block))];
  const placed = listed.length ? blocks.map((block) => (isSection(block) ? queue.shift() : block)) : blocks;
  return placed.map((block) => {
    const visible = hide.includes(block.type) ? false : show.includes(block.type) ? true : block.visible !== false;
    return visible === (block.visible !== false) ? block : { ...block, visible };
  });
}

// What the assistant should know about the colours it just set.
function colourNotes(before, after, input) {
  const { bg, brand } = after.colors;
  return [
    input.background && before.background?.value && ["image", "video"].includes(before.background.type) && `The page's background ${before.background.type === "video" ? "video" : "picture"} was turned off so the colour shows.`,
    input.background && !input.accent && !input.look && brand !== before.colors.brand && "The old button colour was too close to this background, so buttons now use the text colour. Set accent for another one.",
    HEX.test(bg) && HEX.test(brand) && contrast(bg, brand) < 1.6 && "Buttons are hard to see on this background. Choose an accent further from it.",
  ].filter(Boolean);
}

const VISUAL = { layout: ["layouts", "Layout"], look: ["looks", "Look"], base: ["bases", "Background"], heading_font: ["fonts", "Heading font"], body_font: ["fonts", "Text font"], corners: ["corners", "Corners"], buttons: ["buttons", "Buttons"] };

export function planDesign(row, input) {
  if (!Object.keys(input).length) throw refuse("Say what to change: layout, look, base, background, accent, fonts, tagline, corners, buttons, or sections to show, hide or order.");
  for (const key of ["background", "accent"]) if (input[key] && !HEX.test(input[key])) throw refuse(`${key} must be a hex colour such as #0ea5e9.`);
  const { design, theme, built } = currentDesign(row);
  const sections = [...(input.show || []), ...(input.hide || []), ...(input.order || [])];
  const known = new Set([...design.blocks, ...design.sidebarBlocks].map((block) => block.type));
  if (built && (sections.length || input.layout)) throw refuse("This page was built by hand in the page builder, so its layout and sections are changed there. Open Page design for the person. Colours and fonts can be changed here.");
  if (input.hide?.includes("register")) throw refuse("The ticket card always shows.");
  const unknown = sections.find((type) => !known.has(type));
  if (unknown) throw refuse(`This page has no "${unknown}" section. It has: ${[...known].join(", ")}.`);

  const changed = nextTheme(theme, input);
  // By default a visitor's device swaps the page's colours for plain light or dark ones, so chosen colours also say which mode the page opens in.
  const opensIn = input.look || input.base || input.background ? changed.base : null;
  const next = {
    ...design,
    // The standard page ignores the theme and the section list, so any change here moves it to the themed one.
    mode: design.mode === "standard" ? "themed" : design.mode,
    theme: changed,
    ...(opensIn ? { viewerMode: opensIn } : {}),
    blocks: arrange(design.blocks, input),
    sidebarBlocks: arrange(design.sidebarBlocks, input),
  };
  const lines = Object.entries(VISUAL).filter(([key]) => input[key] && !(key === "base" && input.background)).map(([key, [list, label]]) => ({ text: `${label}: ${labelOf(DESIGN[list], input[key])}` }));
  if (input.background) lines.push({ text: `Background: ${changed.colors.bg}` }, { text: `Text: ${changed.colors.text}` });
  if (input.accent || (input.background && changed.colors.brand !== theme.colors.brand)) lines.push({ text: `Button colour: ${changed.colors.brand}` });
  if (input.tagline !== undefined) lines.push({ text: input.tagline.trim() ? `Tagline: ${input.tagline.trim()}` : "Tagline removed" });
  const names = (types) => types.map((type) => getBlockMeta(type)?.label || type).join(", ");
  if (input.show?.length) lines.push({ text: `Showing: ${names(input.show)}` });
  if (input.hide?.length) lines.push({ text: `Hidden: ${names(input.hide)}` });
  if (input.order?.length) lines.push({ text: `Order: ${names(input.order)}` });

  const notes = [
    ...(design.mode === "standard" ? ["The page left the standard look for its own theme, so its colours can differ a little from before."] : []),
    ...colourNotes(theme, changed, input),
    ...(opensIn && design.viewerMode !== opensIn ? ["Everyone now opens the page in these colours, whatever their device uses. Visitors can still switch to light or dark on the page."] : []),
  ];
  const about = { target: "design", title: "Page design", section: "design", lines, notes };
  const unchanged = same(theme, next.theme) && (!opensIn || design.viewerMode === opensIn) && same(design.blocks, next.blocks) && same(design.sidebarBlocks, next.sidebarBlocks);
  if (unchanged) return { ...about, notes: [], edits: [] };
  const stored = row.metadata?.pageDesign;
  const edits = diffObject(PATH, stored, next);
  // Field by field inside a stored theme, so a later colour change doesn't block undoing a font.
  return { ...about, edits: edits.flatMap((edit) => (edit.path.at(-1) === "theme" && stored.theme ? diffObject(edit.path, stored.theme, next.theme) : [edit])) };
}

export function designText(row) {
  const { design, theme, built } = currentDesign(row);
  const named = (list, key) => labelOf(DESIGN[list], key);
  if (built) return "Built by hand in the page builder.";
  const look = design.mode === "standard" ? "Standard page, no theme yet" : `${named("layouts", theme.layout)} layout, ${theme.base} background ${theme.colors.bg}, accent ${theme.colors.brand}, ${theme.font.headingFamily || named("fonts", theme.font.heading)} headings`;
  const list = (visible) => [...design.blocks, ...design.sidebarBlocks].filter((block) => (block.visible !== false) === visible).map((block) => block.type).join(", ");
  const opens = design.mode === "standard" ? "" : ["light", "dark"].includes(design.viewerMode) ? ` Opens in ${design.viewerMode} mode for everyone.` : " Visitors whose device uses the other mode see plain light or dark colours instead.";
  const tagline = theme.tagline ? ` Tagline: "${clip(theme.tagline, 200)}".` : "";
  const phone = phoneLines(design.phone);
  return `${look}.${opens}${tagline} Sections in order: ${list(true)}.${list(false) ? ` Hidden: ${list(false)}.` : ""} ${phone.length ? `Only on phones: ${clip(phone.join("; "), 900)}.` : "Phones follow all of this."}`;
}

export function designOptions() {
  const pairs = (list) => list.map((item) => `${item.key} (${item.label})`).join(", ");
  return [
    "Page design: how the event page looks. Changed with update_design.",
    "  layout:",
    ...PAGE_LAYOUTS.map((layout) => `    ${layout.key}: ${layout.desc}`),
    `  look (a whole set of colours, fonts and shapes): ${pairs(THEME_PRESETS)}`,
    `  heading_font, body_font: ${pairs(FONT_OPTIONS)}`,
    `  base: ${pairs(BASES)}, plain colours; background: any hex colour for the page, with text colours to match; accent: any hex colour; tagline: a line under the title; corners: ${pairs(RADIUS_OPTIONS)}; buttons: ${pairs(BUTTON_STYLES)}`,
    `  show, hide, order: ${pairs(DESIGN.sections)}`,
  ].join("\n");
}
