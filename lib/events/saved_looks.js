import { defaultPageDesign } from "../../components/internal/screens/events/page_block_library.js";
import { phoneKey, resolvePhone, withPhone } from "./phone_design.js";
import { resolveTheme } from "./theme.js";

// A look is how one event's page is designed, kept to use on other events: colours, fonts, layout, which sections show and what phones do differently.
// Words, pictures of the event and anything written for one page stay with the event they belong to.

const COLUMNS = ["blocks", "sidebarBlocks"];
const SECTIONS = new Set(COLUMNS.flatMap((column) => defaultPageDesign()[column].map((block) => block.type)));
const isSection = (block) => SECTIONS.has(block?.type);
const listOf = (value) => (Array.isArray(value) ? value : []);

// A phone's settings without the ones about this event, or about a block only its page has.
function sharedPhone(phone, blocks) {
  const own = new Set(listOf(blocks).filter((block) => !isSection(block)).map(phoneKey));
  const { order, sections, ...rest } = resolvePhone(phone);
  return resolvePhone({
    ...rest,
    title: undefined,
    coverUrl: undefined,
    order: order?.filter((key) => !own.has(key)),
    sections: Object.fromEntries(Object.entries(sections || {}).filter(([key]) => !own.has(key))),
  });
}

export function lookFromDesign(design) {
  const theme = resolveTheme(design);
  return {
    mode: design.mode === "imported" ? "imported" : "themed",
    theme: { ...theme, tagline: "" },
    viewerMode: design.viewerMode,
    showGallery: design.showGallery,
    phone: sharedPhone(design.phone, design.blocks),
    ...Object.fromEntries(COLUMNS.map((column) => [column, listOf(design[column]).filter(isSection).map(({ type, visible }) => ({ type, visible: visible !== false }))])),
  };
}

// The event's own blocks in the look's order. What the look doesn't know stays behind the block it follows now.
function arrangeLike(blocks, wanted) {
  const out = listOf(wanted).flatMap(({ type, visible }) => {
    const block = blocks.find((item) => item.type === type);
    return block ? [{ ...block, visible }] : [];
  });
  const placed = new Set(out.map((block) => block.id));
  blocks.forEach((block, i) => {
    if (placed.has(block.id)) return;
    const before = i ? out.findIndex((item) => item.id === blocks[i - 1].id) : -1;
    out.splice(before + 1, 0, block);
  });
  return out;
}

export function designWithLook(design, look, id) {
  if (!look?.theme) return design;
  const start = { ...defaultPageDesign(), ...design };
  const theme = resolveTheme(start);
  const phone = resolvePhone(start.phone);
  return {
    ...start,
    mode: look.mode === "imported" ? "imported" : "themed",
    // A logo this event already has is its own.
    theme: { ...look.theme, tagline: theme.tagline, logo: theme.logo?.url || !look.theme.logo?.url ? theme.logo : look.theme.logo },
    ...(look.viewerMode ? { viewerMode: look.viewerMode } : {}),
    showGallery: look.showGallery ?? start.showGallery,
    phone: withPhone(look.phone, { title: phone.title, coverUrl: phone.coverUrl }),
    ...Object.fromEntries(COLUMNS.map((column) => [column, arrangeLike(listOf(start[column]), look[column])])),
    presetKey: `saved:${id}`,
  };
}
