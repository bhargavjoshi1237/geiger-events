import { settingsView } from "../control/settings_engine.js";
import { dealFields, dealInput, dealWords, isDeal, requireDeal } from "./deals.js";
import { diffObject, same } from "./edits.js";
import { findGroup, storedOf } from "./groups.js";
import { withLibrary } from "./library.js";
import { listItems, releasesOf, titleOf } from "./lists.js";
import { refuse } from "./refuse.js";
import { cleanFields, clip, show, takes, told } from "./values.js";

// Settings groups that hold single values, and how any group reads as text.

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function groupOrRefuse(id) {
  const group = findGroup(id);
  if (!group) throw refuse(`There is no settings group "${id}". Use find_settings to look for the right one.`);
  return group;
}

// One line per change. What buyers pay is told as the whole deal, never as loose numbers.
function linesFor(group, row, changed, next) {
  const priced = isDeal(group.key) ? dealFields(group.key) : [];
  const keys = Object.keys(changed);
  const lines = keys.filter((key) => !priced.includes(key)).map((key) => {
    const field = group.fields.find((item) => item.key === key);
    const deal = group.key === "ticketRules" && changed[key] && isDeal(key) ? `, ${dealWords(key, row.metadata?.[key], row)}` : "";
    return { text: `${field.label}: ${told(field, changed[key])}${deal}` };
  });
  return keys.some((key) => priced.includes(key)) ? [{ text: `${group.title}: ${dealWords(group.key, next, row)}` }, ...lines] : lines;
}

function checkDeals(group, row, changed, next) {
  const keys = Object.keys(changed);
  if (group.key === "ticketRules") {
    for (const key of keys) if (changed[key] && isDeal(key)) requireDeal(key, row.metadata?.[key], { turningOn: true });
  } else if (isDeal(group.key) && keys.some((key) => dealFields(group.key).includes(key))) requireDeal(group.key, next);
}

export function planSettings(row, { id, values }, { library } = {}) {
  const group = withLibrary(groupOrRefuse(id), library);
  if (group.shape === "list") throw refuse(`${group.id} is a list. Use update_list for it.`);
  const stored = storedOf(group, row);
  const given = dealInput(group.key, cleanFields(group, values));
  if (!Object.keys(given).length) throw refuse(`Say what to change. ${group.id} has: ${group.fields.map((field) => field.key).join(", ")}.`);
  const now = settingsView(group.engine, stored);
  const changed = Object.fromEntries(Object.entries(given).filter(([key, value]) => !same(now[key] ?? "", value ?? "")));
  const off = group.feature && row.metadata?.ticketRules?.[group.feature] !== true;
  const notes = off ? [`This only counts once ${group.feature} is on in event.ticketRules, and it's off now.`] : [];
  const about = { target: group.id, title: group.title, section: group.section, lines: [], notes };
  if (!Object.keys(changed).length) return { ...about, edits: [] };

  const path = ["metadata", group.key];
  if (group.shape === "value") return { ...about, lines: linesFor(group, row, changed), edits: [{ path, value: Object.values(changed)[0] }] };
  const next = { ...group.engine.defaults, ...(isObject(stored) ? stored : {}), ...changed };
  checkDeals(group, row, changed, next);
  notes.push(...(group.notes?.(row, next) || []));
  const edits = group.edits ? group.edits(row, next) : diffObject(path, stored, next);
  if (!edits) throw refuse(group.empty);
  return { ...about, lines: linesFor(group, row, changed, next), edits };
}

const LIST_BUDGET = 2400;
const NAMES_SHARE = 0.6;

// Items in full for as long as they fit and the rest by name, so every one can still be found. `offset` starts further down.
export function listLines(group, items, { budget = LIST_BUDGET, offset = 0, ids = true, ...options } = {}) {
  const rest = items.slice(offset);
  if (!rest.length) return [`There are only ${items.length} items.`];
  const mark = (item) => (ids ? `[${item.id}]` : "-");
  const names = rest.map((item) => `${mark(item)} ${clip(titleOf(group, item), 40)}`);
  const lines = [];
  let room = budget;
  let waiting = names.reduce((sum, name) => sum + name.length + 2, 0);
  for (const item of rest) {
    waiting -= names[lines.length].length + 2;
    const most = Math.floor(room - Math.min(waiting, budget * NAMES_SHARE));
    const line = `${mark(item)} ${itemText(group, item, options)}`;
    if (lines.length && line.length >= most) break;
    lines.push(line.slice(0, Math.max(most, 200)));
    room -= lines.at(-1).length + 1;
  }
  const full = lines.length;
  if (full === rest.length) return lines;
  let named = full;
  for (; named < rest.length && names[named].length + 2 <= room; named += 1) room -= names[named].length + 2;
  if (named > full) lines.push(`By name only: ${names.slice(full, named).join(", ")}`);
  const left = rest.length - named;
  if (!ids) return left ? [...lines, `And ${left} more.`] : lines;
  return [...lines, `Use read_settings for ${group.id} with offset ${offset + full} to read on in full${left ? `, or offset ${offset + named} for the ${left} not named here` : ""}.`];
}

// A group with its fields, what each takes and what it is now. `whole` keeps line breaks, for text that is about to be rewritten.
export function groupText(group, row, { max = 200, whole = false, budget = LIST_BUDGET, offset = 0 } = {}) {
  const stored = storedOf(group, row);
  const head = `${group.id}: ${group.title}. ${group.description}`;
  if (group.shape === "list") {
    const items = listItems(group, stored);
    const about = `  A list, changed with update_list. Each item has ${group.fields.map((field) => `${field.key} (${takes(field)})`).join("; ")}.${group.required.length ? ` New items need ${group.required.join(", ")}.` : ""}`;
    const lines = items.length ? listLines(group, items, { budget: Math.max(budget - head.length - about.length, 400), offset, max, whole }) : ["It's empty."];
    return [head, about, ...lines.map((line) => `  ${line}`)].join("\n");
  }
  const now = settingsView(group.engine, stored);
  return [head, ...group.fields.map((field) => `  ${field.key} (${takes(field)}) ${field.label}: ${show(field, now[field.key], { max, whole })}${field.hint ? `. ${field.hint}` : ""}`)].join("\n");
}

const filled = (value) => value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && !value.length);

// A ticket sold in releases has no quantity of its own.
function fieldText(group, field, item, options) {
  if (group.key === "tickets" && field.key === "qty" && releasesOf(item)) return `sold in releases that set the quantity: ${releasesOf(item)}`;
  // Another event's ticket types can't be picked here, so they aren't named.
  if (!filled(item[field.key]) || (field.library && !field.options?.length)) return "";
  if (field.type === "choices") return `${field.key}: ${item[field.key].map((option) => `${option.label} (price ${Number(option.price) || 0})`).join(", ")}`;
  return `${field.key}: ${show(field, item[field.key], options)}`;
}

function itemText(group, item, options) {
  return group.fields.map((field) => fieldText(group, field, item, options)).filter(Boolean).join("; ");
}
