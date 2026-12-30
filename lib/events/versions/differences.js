import { placeOf } from "../reuse/places.js";
import { showDate } from "../reuse/dates.js";
import { priceText } from "../reuse/plan.js";
import { same } from "../rebase.js";

// What is different between two states of an event, in words: [{ label, lines }]. A state is { columns, metadata }, as versions hold it.

const COLUMNS = {
  name: "Event name",
  type: "Format",
  event_date: "Date",
  event_time: "Time",
  timezone: "Time zone",
  venue: "Venue",
  address: "Address",
  city: "City",
  capacity: "Capacity",
  organizer: "Organizer",
  summary: "Summary",
  cover_url: "Cover image",
  gallery: "Gallery",
};

const FEATURES = {
  earlybird: "Early-bird pricing",
  groupPurchase: "Group purchasing",
  donation: "Donations",
  accessCode: "Access codes",
  reserved: "Reserved seating",
};

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const changedKeys = (before, after) => [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])].filter((key) => !same(before?.[key], after?.[key]));
const isBlank = (value) => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length) || (isObject(value) && !Object.keys(value).length);
const spelled = (key) => key.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/^./, (first) => first.toUpperCase());
const clip = (text, max) => (text.length > max ? `${text.slice(0, max).trimEnd()}…` : text);
const titleOf = (item) => {
  const found = [item?.name, item?.title, item?.label, item?.q, item?.code].find((value) => typeof value === "string" && value.trim());
  return found ? clip(found.trim(), 60) : "";
};
const named = (list) => list.map((name) => name || "one without a name").join(", ");

// A value short enough to read at a glance, or "" for one that isn't.
function shown(value) {
  if (typeof value === "number") return value.toLocaleString("en-US");
  if (typeof value !== "string" || value.length > 60 || /^(https?:|data:|#)|[<\n]/.test(value)) return "";
  return showDate(value) || (/^\d{2}:\d{2}$/.test(value) ? value : `“${value.trim()}”`);
}

function valueLine(before, after) {
  if (isBlank(after)) return "Removed";
  const next = shown(after);
  if (isBlank(before)) return next ? `Set to ${next}` : "Added";
  const old = shown(before);
  return old && next ? `${old} to ${next}` : "Changed";
}

const listOf = (value) => (Array.isArray(value) ? value : []).filter(isObject);
const byId = (list) => new Map(list.map((item, i) => [String(item.id ?? `at ${i}`), item]));

function listLines(before, after, describe) {
  const [old, next] = [byId(listOf(before)), byId(listOf(after))];
  const added = [...next].filter(([id]) => !old.has(id)).map(([, item]) => item);
  const removed = [...old].filter(([id]) => !next.has(id)).map(([, item]) => item);
  const changed = [...next].filter(([id, item]) => old.has(id) && !same(old.get(id), item)).map(([id, item]) => [old.get(id), item]);
  const order = (from, other) => [...from.keys()].filter((id) => other.has(id)).join();
  const lines = describe
    ? [...added.map((item) => describe(null, item)), ...changed.map(([from, to]) => describe(from, to)), ...removed.map((item) => describe(item, null))]
    : [
        added.length && `Added: ${named(added.map(titleOf))}`,
        changed.length && `Changed: ${named(changed.map(([, item]) => titleOf(item)))}`,
        removed.length && `Removed: ${named(removed.map(titleOf))}`,
      ];
  if (order(old, next) !== order(next, old)) lines.push("New order");
  return lines.filter(Boolean);
}

const quantity = (ticket) => (Number(ticket.qty) > 0 ? `${Number(ticket.qty).toLocaleString("en-US")} for sale` : "no limit on how many");
const ticketFacts = (ticket, currency) => `${Number(ticket.price) > 0 ? priceText(ticket.price, currency) : "free"}, ${quantity(ticket)}`;

const ticketLine = (oldCurrency, currency) => (before, after) => {
  if (!before) return `Added ${titleOf(after) || "a ticket"}: ${ticketFacts(after, currency)}`;
  if (!after) return `Removed ${titleOf(before) || "a ticket"}: ${ticketFacts(before, oldCurrency)}`;
  const price = (ticket, code) => (Number(ticket.price) > 0 ? priceText(ticket.price, code) : "free");
  const facts = [
    titleOf(before) !== titleOf(after) && `was called ${titleOf(before) || "nothing"}`,
    Number(before.price || 0) !== Number(after.price || 0) && `${price(before, oldCurrency)} to ${price(after, currency)}`,
    Number(before.qty || 0) !== Number(after.qty || 0) && `${quantity(before)} to ${quantity(after)}`,
  ].filter(Boolean);
  const rest = Object.keys({ ...before, ...after }).some((key) => !["name", "price", "qty"].includes(key) && !same(before[key], after[key]) && !(isBlank(before[key]) && isBlank(after[key])));
  if (rest) facts.push(facts.length ? "other settings changed" : "settings changed");
  // Nothing a person would see: only the way a value is stored.
  return facts.length ? `${titleOf(after) || "A ticket"}: ${facts.join(", ")}` : "";
};

function settingLines(before, after) {
  const [old, next] = [before || {}, after || {}];
  const keys = changedKeys(old, next).filter((key) => !(isBlank(old[key]) && isBlank(next[key])));
  const isSwitch = (key) => [old[key], next[key]].every((value) => value === undefined || value === null || typeof value === "boolean");
  const lines = keys.filter(isSwitch).map((key) => {
    const state = next[key] ? "on" : "off";
    return key === "enabled" ? `Turned ${state}` : `${spelled(key)}: ${state}`;
  });
  for (const key of keys.filter((name) => !isSwitch(name))) {
    const line = Array.isArray(old[key]) || Array.isArray(next[key]) || isObject(old[key]) || isObject(next[key]) ? "" : valueLine(old[key], next[key]);
    lines.push(line && line !== "Changed" ? `${spelled(key)}: ${line.charAt(0).toLowerCase()}${line.slice(1)}` : `${spelled(key)} changed`);
  }
  return lines;
}

const PARTS_OF_DESIGN = { mode: "Style", accent: "Colors", font: "Fonts", cover: "Cover", blocks: "Sections on the page", sidebarBlocks: "Sections beside the page", showGallery: "Gallery", tree: "Page builder", customCode: "Custom code", footer: "Footer", phone: "Phone page" };
const PARTS_OF_THEME = [[/^layout/, "Layout"], [/^(colors|base|preset|accent)/, "Colors"], [/^font|^heading|^bodyWeight/, "Fonts"], [/^(logo|favicon)/, "Logo"], [/^header/, "Header"], [/^footer/, "Footer"], [/^(cover|hero)/, "Cover"], [/^radius/, "Corners"], [/^button/, "Buttons"], [/^background/, "Background"]];
const themePart = (key) => PARTS_OF_THEME.find(([pattern]) => pattern.test(key))?.[1] || "Theme";

function designLines(before, after) {
  if (isBlank(before)) return ["Added"];
  if (isBlank(after)) return ["Back to the standard page"];
  const parts = changedKeys(before, after).flatMap((key) => (key === "theme" ? changedKeys(before.theme, after.theme).map(themePart) : PARTS_OF_DESIGN[key] || "Other settings"));
  return [...new Set(parts)].map((part) => `${part} changed`);
}

function metadataLines(key, before, after, currencies) {
  if (key === "tickets") return listLines(before, after, ticketLine(...currencies));
  if (key === "pageDesign") return designLines(before, after);
  if (key === "ticketRules") {
    const [old, next] = [before || {}, after || {}];
    return changedKeys(old, next).filter((rule) => Boolean(old[rule]) !== Boolean(next[rule])).map((rule) => `${FEATURES[rule] || spelled(rule)}: ${next[rule] ? "on" : "off"}`);
  }
  if ([before, after].some((value) => listOf(value).length)) return listLines(before, after);
  if (Array.isArray(before) || Array.isArray(after)) return [isBlank(after) ? "Removed" : isBlank(before) ? "Added" : "Changed"];
  if (isObject(before) || isObject(after)) return settingLines(before, after);
  if (typeof before === "boolean" || typeof after === "boolean") return [after ? "On" : "Off"];
  return [valueLine(before, after)];
}

function columnLine(key, before, after) {
  if (key === "gallery") {
    const [old, next] = [before, after].map((list) => (Array.isArray(list) ? list.length : 0));
    return old === next ? "Changed" : `${old} to ${next} ${next === 1 ? "picture" : "pictures"}`;
  }
  if (key === "capacity") return `${Number(before) > 0 ? shown(Number(before)) : "no limit"} to ${Number(after) > 0 ? shown(Number(after)) : "no limit"}`;
  return valueLine(before, after);
}

export function differences(before, after) {
  const groups = new Map();
  const add = (label, lines) => lines.length && groups.set(label, [...new Set([...(groups.get(label) || []), ...lines])]);
  const [old, next] = [before, after].map((state) => ({ columns: state?.columns || {}, metadata: state?.metadata || {} }));

  for (const [key, label] of Object.entries(COLUMNS)) {
    if (!same(old.columns[key], next.columns[key]) && !(isBlank(old.columns[key]) && isBlank(next.columns[key]))) add(label, [columnLine(key, old.columns[key], next.columns[key])]);
  }
  const currencies = [old, next].map((state) => state.metadata.payments?.currency);
  // Tickets first, then the rest by name, so the list doesn't jump about.
  const keys = [...new Set([...Object.keys(old.metadata), ...Object.keys(next.metadata)])].sort((a, b) => (b === "tickets") - (a === "tickets") || placeOf(a)[0].localeCompare(placeOf(b)[0]));
  for (const key of keys) {
    const [from, to] = [old.metadata[key], next.metadata[key]];
    if (same(from, to) || (isBlank(from) && isBlank(to))) continue;
    const lines = metadataLines(key, from, to, currencies);
    add(placeOf(key)[0], lines.length ? lines : ["Changed"]);
  }
  return [...groups].map(([label, lines]) => ({ label, lines }));
}
