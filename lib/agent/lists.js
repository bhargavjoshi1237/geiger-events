import { randomUUID } from "node:crypto";

import { mergeTickets } from "../control/event_fields.js";
import { parseSettingsPatch } from "../control/settings_engine.js";
import { priceText } from "../events/reuse/plan.js";
import { sectionSettings, timeToMinutes } from "../events/schedule_items.js";
import { diffList, same } from "./edits.js";
import { LISTS, findGroup } from "./groups.js";
import { refuse } from "./refuse.js";
import { cleanFields, clip, knownFields, show, told } from "./values.js";

// Lists on the event: tickets, schedule, guests, FAQ and the rest. Items are merged onto the stored ones, so settings only the dashboard shows survive.

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const blank = (value) => value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length);
const pick = (item, keys) => Object.fromEntries(keys.map((key) => [key, item[key]]));
const newId = (prefix) => `${prefix}_${randomUUID().slice(0, 8)}`;
const most = (group) => (group.key === "tickets" ? 100 : 200);

export const currencyOf = (row) => row.metadata?.payments?.currency || "usd";

// Older items can be stored without an id, or with one another item has. They get one from their place, the same each time the list is read.
export function listItems(group, stored) {
  const taken = new Set();
  return (Array.isArray(stored) ? stored : []).filter(isObject).map((item, i) => {
    let { id } = item;
    for (let n = 1; id == null || taken.has(String(id)); n += 1) id = `${group.key}_${i + n}`;
    taken.add(String(id));
    return id === item.id ? item : { ...item, id };
  });
}

const titleField = (group) => group.fields[group.key === "schedule" ? 1 : 0];
export const titleOf = (group, item) => show(titleField(group), item[titleField(group).key]);

const ticketText = (item, currency) =>
  `${titleOf(findGroup("event.tickets"), item)}: ${Number(item.price) > 0 ? priceText(item.price, currency) : "free"}, ${Number(item.qty) > 0 ? `${item.qty} tickets` : "unlimited"}`;

// One item on one line, the way the person sees it in the list of changes.
export function lineOf(group, item, currency) {
  if (group.key === "tickets") return ticketText(item, currency);
  if (group.key === "schedule") return [item.time, titleOf(group, item)].filter(Boolean).join(" ");
  if (group.key === "guests") return [titleOf(group, item), item.role, item.company].filter(Boolean).map((part) => clip(part, 60)).join(", ");
  if (group.key === "sectionNotes") return `${titleOf(group, item)}: ${clip(item.text, 80)}`;
  if (group.key === "offerings") return `${titleOf(group, item)}: ${(item.options || []).map((option) => `${option.label} ${Number(option.price) > 0 ? `+${priceText(option.price, currency)}` : "no extra cost"}`).join(", ")}`;
  return titleOf(group, item);
}

function changedLine(group, before, after, currency) {
  const fields = group.fields.filter((field) => !same(before[field.key], after[field.key]));
  const shown = fields.filter((field) => !(group.key === "tickets" && ["name", "price", "qty"].includes(field.key)));
  const rest = shown.map((field) => `${field.label.toLowerCase()} ${field.type === "choices" ? "changed" : told(field, after[field.key], { max: 60 })}`).join(", ");
  if (group.key === "tickets") return [ticketText(after, currency), rest].filter(Boolean).join(", ");
  return `${titleOf(group, after)}: ${rest}`;
}

// An option keeps its id when its label stays, because orders point at it.
function choices(given, stored = []) {
  return given.map((option) => {
    const label = String(option.label ?? "").trim().slice(0, 200);
    if (!label) throw refuse("Each option needs a label and a price.");
    const price = blank(option.price) ? NaN : Number(option.price);
    if (!Number.isFinite(price) || price < 0) throw refuse(`${label} needs a price. 0 means no extra cost. If the person hasn't said, ask them.`);
    const known = stored.find((item) => String(item.label).trim().toLowerCase() === label.toLowerCase());
    return { ...(known || { id: newId("opt") }), label, price };
  });
}

function merge(group, base, fields, defaults) {
  if (group.key === "tickets") {
    const whole = base ? { ...pick(base, ["name", "price", "qty", "description"]), ...fields, id: String(base.id) } : fields;
    const [next] = mergeTickets(base ? [base] : [], [whole], () => newId("tkt"));
    return base ? { ...base, ...pick(next, Object.keys(fields)) } : next;
  }
  const { options, ...rest } = fields;
  const [next] = parseSettingsPatch({ ...group.engine, itemDefaults: { ...group.engine.itemDefaults, ...defaults } }, { items: [base ? { ...rest, id: base.id } : rest] }, base ? [base] : []);
  return options ? { ...next, options: choices(options, base?.options) } : next;
}

const NEEDS = {
  "event.tickets": "0 price means free and 0 qty means unlimited. If the person hasn't said, ask them.",
};

function needed(group, item) {
  const missing = group.required.filter((key) => blank(item[key]));
  if (!missing.length) return;
  const name = titleOf(group, item);
  throw refuse(`${name === "not set" ? "The new item" : name} needs ${missing.join(" and ")}. ${NEEDS[group.id] || ""}`.trim());
}

// A running order that is already in time order stays that way. Times before 6:00 belong to the night of an event that starts later.
function placeByTime(items, added) {
  const minutes = items.map((item) => timeToMinutes(item.time));
  const night = (at) => (at !== null && at < 360 && minutes[0] >= 360 ? at + 1440 : at);
  const times = minutes.map(night);
  if (!items.length || times.some((at, i) => at === null || (i && at < times[i - 1]))) return [...items, ...added];
  return added.reduce((list, item) => {
    const at = night(timeToMinutes(item.time));
    const next = at === null ? -1 : list.findIndex((other) => night(timeToMinutes(other.time)) > at);
    return next < 0 ? [...list, item] : list.toSpliced(next, 0, item);
  }, items);
}

export function planList(row, { id, add = [], change = [], remove = [], order = [] }) {
  const group = findGroup(id);
  if (group?.shape !== "list") throw refuse(`${id} isn't a list. The lists are: ${LISTS.map((item) => item.id).join(", ")}.${group ? " Use update_settings for this one." : ""}`);
  if (!add.length && !change.length && !remove.length && !order.length) throw refuse("Send at least one of add, change, remove or order.");

  const stored = row.metadata?.[group.key];
  const before = listItems(group, stored);
  const currency = currencyOf(row);
  const known = () => (before.length ? `It has: ${before.slice(0, 40).map((item) => `${item.id} (${clip(titleOf(group, item), 40)})`).join(", ")}.` : "It's empty.");
  const find = (itemId) => {
    const item = before.find((other) => String(other.id) === String(itemId));
    if (!item) throw refuse(`${group.id} has no item "${itemId}". ${known()}`);
    return item;
  };

  const gone = new Set(remove.map((itemId) => String(find(itemId).id)));
  if (group.key === "tickets") {
    const sold = before.find((item) => gone.has(String(item.id)) && Number(row.metadata.ticketSold?.[item.id]) > 0);
    if (sold) throw refuse(`People already hold ${titleOf(group, sold)} tickets, so it can't be removed. Open Tickets for the person if they want to stop selling it.`);
  }

  const next = new Map(before.filter((item) => !gone.has(String(item.id))).map((item) => [String(item.id), item]));
  for (const { id: itemId, ...input } of change) {
    if (blank(itemId)) throw refuse(`Each item in change needs its id. ${known()}`);
    const key = String(find(itemId).id);
    if (!next.has(key)) throw refuse(`"${itemId}" can't be changed and removed in one call.`);
    if (!Object.keys(input).length) throw refuse(`Say what to change on "${itemId}".`);
    const merged = merge(group, next.get(key), cleanFields(group, input));
    needed({ ...group, required: group.required.filter((field) => field in input) }, merged);
    next.set(key, merged);
  }
  const defaults = group.key === "schedule" ? sectionSettings(before) : {};
  const added = add.map(({ id: _id, ...input }) => {
    knownFields(group, input);
    needed(group, input);
    return merge(group, null, cleanFields(group, input), defaults);
  });

  let after = group.key === "schedule" ? placeByTime([...next.values()], added) : [...next.values(), ...added];
  if (after.length > most(group)) throw refuse(`${group.title} can hold at most ${most(group)} items.`);
  if (order.length) {
    const first = [...new Set(order.map(String))].map((itemId) => find(itemId)).filter((item) => next.has(String(item.id))).map((item) => next.get(String(item.id)));
    after = [...first, ...after.filter((item) => !first.includes(item))];
  }

  const lines = [
    ...before.filter((item) => gone.has(String(item.id))).map((item) => ({ text: `Removed ${titleOf(group, item)}` })),
    ...before.filter((item) => next.has(String(item.id)) && !same(item, next.get(String(item.id)))).map((item) => ({ text: changedLine(group, item, next.get(String(item.id)), currency) })),
    ...added.map((item) => ({ text: lineOf(group, item, currency), id: item.id })),
  ];
  if (order.length && !lines.length) lines.push({ text: `New order: ${clip(after.map((item) => titleOf(group, item)).join(", "), 200)}` });
  return { target: group.id, title: group.title, section: group.section, lines, edits: diffList(["metadata", group.key], stored, after) };
}
