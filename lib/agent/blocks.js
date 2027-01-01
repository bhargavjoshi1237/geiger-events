import { randomUUID } from "node:crypto";

import { BLOCK_ALIGN_OPTIONS, BLOCK_BACKGROUND_OPTIONS, DEFAULT_BLOCK_LAYOUT, SIDEBAR_CONTENT_TYPES, SPACER_SIZE_OPTIONS, getBlockMeta } from "../../components/internal/screens/events/page_block_library.js";
import { ctaHref } from "../events/ctas.js";
import { videoEmbed } from "../events/gallery.js";
import { LEFT_STANDARD, blockName, currentDesign, designEdits, isSection, openedUp } from "./design.js";
import { same } from "./edits.js";
import { refuse } from "./refuse.js";
import { clip } from "./values.js";

// Extra parts the person wants on the page beside its own sections: a heading, text, a picture, buttons, a video, a line or some space.

const MOST_BLOCKS = 60;
const MOST_BUTTONS = 6;
const MOST_TEXT = { heading: 200, text: 5000 };
const MOST_CAPTION = 300;
const MOST_LABEL = 60;

// The kinds the assistant adds, and the block each one is on the page. Text goes in as rich text, so it can hold lists and links.
const KINDS = { heading: "heading", text: "richtext", picture: "image", buttons: "buttons", video: "video", line: "divider", space: "spacer" };
const KIND_OF = { ...Object.fromEntries(Object.entries(KINDS).map(([kind, type]) => [type, kind])), text: "text" };
const TAKES = { heading: ["text"], text: ["text"], picture: ["link", "caption"], buttons: ["buttons"], video: ["link"], line: [], space: ["size"] };
const NEEDS = { heading: "text", text: "text", picture: "link", buttons: "buttons", video: "link" };
const LAYOUT = ["align", "background"];
const BACKGROUNDS = { none: "none", card: "surface", tint: "brand" };
const START = "start";

const keysOf = (options) => options.map((option) => option.key);
const text = (description, more) => ({ type: "string", description, ...more });

const FIELDS = {
  after: text("What it comes after: a section such as location, or a block's id. start puts it first. Left out, it follows the one before it in this call, or goes last."),
  text: text("The words of a heading or text. Text can use **bold**, [links](https://…) and - lists."),
  link: text("The picture's or video's full address, from the person. For a picture they attached, use place_picture."),
  caption: text("Small line under a picture."),
  buttons: {
    type: "array", description: "The buttons of a buttons block, all of them.",
    items: { type: "object", properties: { label: text("Words on it."), link: text("Where it goes: a web address, mailto:, tel:, or #tickets for the tickets on this page."), outline: { type: "boolean", description: "True for one without a fill." } }, required: ["label", "link"], additionalProperties: false },
  },
  size: { type: "string", enum: keysOf(SPACER_SIZE_OPTIONS), description: "How much space." },
  align: { type: "string", enum: keysOf(BLOCK_ALIGN_OPTIONS), description: "Which side it sits on." },
  background: { type: "string", enum: Object.keys(BACKGROUNDS), description: "A box behind it." },
};
const item = (more, required) => ({ type: "object", properties: { ...more, ...FIELDS }, required, additionalProperties: false });

export const BLOCKS_SCHEMA = {
  add: { type: "array", maxItems: 20, description: "New ones, in order.", items: item({ kind: { type: "string", enum: Object.keys(KINDS), description: "What it is." } }, ["kind"]) },
  change: { type: "array", maxItems: 20, description: "Ones already there, by id, with only what changes. after moves it.", items: item({ id: text("Its id from read_event.") }, ["id"]) },
  remove: { type: "array", maxItems: 40, description: "Ids to take away.", items: { type: "string" } },
};

export function webAddress(name, value) {
  const href = ctaHref(value);
  if (!/^https:\/\/[^/]+\.[^/]+/i.test(href || "")) throw refuse(`${name} must be a full web address that starts with https://.`);
  return href;
}

function words(name, value, most) {
  const out = value.trim();
  if (out.length > most) throw refuse(`${name} can be at most ${most} characters.`);
  return out;
}

function buttonsOf(list) {
  if (list.length > MOST_BUTTONS) throw refuse(`One block can hold at most ${MOST_BUTTONS} buttons.`);
  return list.map(({ label, link, outline }) => {
    const url = ctaHref(link);
    if (!label.trim() || !url) throw refuse("Each button needs a label and a link, such as https://example.com, mailto:name@example.com or tel:+441234567890.");
    return { label: words("A button's label", label, MOST_LABEL), url, style: outline ? "outline" : "solid" };
  });
}

// What a block holds, from what the call says about it.
function propsOf(kind, input) {
  const wrong = Object.keys(input).find((key) => !["after", "id", "kind", ...LAYOUT, ...TAKES[kind]].includes(key));
  if (wrong) throw refuse(`A ${kind} block has no ${wrong}. It takes: ${[...TAKES[kind], "after", ...LAYOUT].join(", ")}.`);
  const out = {};
  if (input.text !== undefined) out.text = words(`A ${kind}`, input.text, MOST_TEXT[kind]);
  if (input.caption !== undefined) out.caption = words("A caption", input.caption, MOST_CAPTION);
  if (input.size !== undefined) out.size = input.size;
  if (input.buttons !== undefined) out.items = buttonsOf(input.buttons);
  if (input.link !== undefined) {
    out.url = webAddress("link", input.link);
    if (kind === "video" && !videoEmbed(out.url)) throw refuse("That video can't be shown on the page. It takes YouTube, Vimeo, or the address of a video file.");
  }
  const need = NEEDS[kind];
  const empty = need && input[need] !== undefined && !input[need].length;
  if (empty) throw refuse(`A ${kind} block can't be empty. Take it away with remove instead.`);
  return out;
}

const layoutOf = ({ align, background }) => ({ ...(align ? { align } : {}), ...(background ? { background: BACKGROUNDS[background] } : {}) });

function newBlock(input) {
  const { kind } = input;
  const type = KINDS[kind];
  if (NEEDS[kind] && input[NEEDS[kind]] === undefined) throw refuse(`A ${kind} block needs ${NEEDS[kind]}.`);
  const props = { ...getBlockMeta(type).defaultProps, ...propsOf(kind, input) };
  return { id: `${type}-${randomUUID().slice(0, 8)}`, type, visible: true, props, layout: { ...DEFAULT_BLOCK_LAYOUT, ...layoutOf(input) } };
}

function changedBlock(block, input) {
  const kind = KIND_OF[block.type];
  const own = Object.keys(input).filter((key) => !["id", "after", ...LAYOUT].includes(key));
  if (!kind && own.length) throw refuse(`${blockName(block)} is changed by the person, in Page design. It can be moved or taken away here.`);
  const props = kind ? propsOf(kind, input) : {};
  return { ...block, ...(Object.keys(props).length ? { props: { ...block.props, ...props } } : {}), ...(Object.keys(layoutOf(input)).length ? { layout: { ...DEFAULT_BLOCK_LAYOUT, ...block.layout, ...layoutOf(input) } } : {}) };
}

const nameIn = (block) => (isSection(block) ? block.type : block.id);

export function planBlocks(row, { add = [], change = [], remove = [] }) {
  if (!add.length && !change.length && !remove.length) throw refuse("Send at least one of add, change or remove.");
  const { design, built } = currentDesign(row);
  if (built) throw refuse("This page was built by hand in the page builder, so its parts are added and changed there. Open Page design for the person.");

  const columns = { blocks: [...design.blocks], sidebarBlocks: [...design.sidebarBlocks] };
  const all = () => [...columns.blocks, ...columns.sidebarBlocks];
  const columnOf = (block) => (columns.blocks.includes(block) ? "blocks" : "sidebarBlocks");
  const places = () => all().map(nameIn).join(", ");
  const own = (id) => {
    const block = all().find((other) => !isSection(other) && other.id === id);
    if (block) return block;
    const section = all().find((other) => isSection(other) && other.type === id);
    throw refuse(section ? `${id} is one of the page's own sections. Show, hide and order those with update_design, and change what's in them with their own list or settings.` : `There is no added block "${clip(id, 60)}". ${all().some((other) => !isSection(other)) ? `There are: ${all().filter((other) => !isSection(other)).map((other) => `${other.id} (${blockName(other)})`).join(", ")}.` : "None have been added yet."}`);
  };

  const put = (block, after) => {
    const place = after === "register" || after === "tickets" ? "register" : after;
    if (place === START) return columns.blocks.unshift(block);
    const anchor = place === undefined ? columns.blocks.at(-1) : all().find((other) => nameIn(other) === place || other.id === place);
    if (!anchor && place !== undefined) throw refuse(`There is nothing called "${clip(place, 60)}" on the page to put it after. There is: ${START}, ${places()}.`);
    const column = anchor ? columnOf(anchor) : "blocks";
    if (column === "sidebarBlocks" && !SIDEBAR_CONTENT_TYPES.includes(block.type)) throw refuse(`${blockName(block)} doesn't fit in the column beside the page. Put it after one of: ${columns.blocks.map(nameIn).join(", ")}.`);
    return columns[column].splice(anchor ? columns[column].indexOf(anchor) + 1 : 0, 0, block);
  };

  const lines = [];
  const placeOf = (block) => {
    const list = columns[columnOf(block)];
    const before = list[list.indexOf(block) - 1];
    return before ? `after ${blockName(before)}` : "first on the page";
  };
  for (const id of remove) {
    const block = own(id);
    const column = columnOf(block);
    columns[column] = columns[column].filter((other) => other !== block);
    lines.push({ text: `Removed: ${blockName(block)}` });
  }
  for (const input of change) {
    const block = own(input.id);
    const next = changedBlock(block, input);
    const column = columnOf(block);
    columns[column] = columns[column].map((other) => (other === block ? next : other));
    if (!same(block, next)) lines.push({ text: `Changed: ${blockName(next)}` });
    if (input.after === undefined) continue;
    if (input.after === block.id) throw refuse("A block can't come after itself.");
    const before = placeOf(next);
    columns[column] = columns[column].filter((other) => other !== next);
    put(next, input.after);
    if (placeOf(next) !== before) lines.push({ text: `Moved: ${blockName(next)}, now ${placeOf(next)}` });
  }
  // Several that name the same place, or none, keep the order they were sent in.
  const last = new Map();
  let previous;
  for (const input of add) {
    const block = newBlock(input);
    put(block, input.after === undefined ? previous : (last.get(input.after) ?? input.after));
    last.set(input.after, block.id);
    previous = block.id;
    lines.push({ text: `Added: ${blockName(block)}, ${placeOf(block)}`, id: block.id });
  }
  if (all().filter((block) => !isSection(block)).length > MOST_BLOCKS) throw refuse(`A page can hold at most ${MOST_BLOCKS} added blocks.`);

  const next = openedUp({ ...design, ...columns });
  const notes = design.mode === "standard" ? [LEFT_STANDARD] : [];
  return { target: "blocks", title: "Page content", section: "design", lines, notes, edits: lines.length ? designEdits(row, next) : [] };
}
