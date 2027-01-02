import { fieldValue } from "../control/records_engine.js";
import { CTA_STYLES, ctaHref } from "../events/ctas.js";
import { refuse } from "./refuse.js";
import { coerce } from "./validate.js";

// One setting's value: what it may be, in words, the check on what the assistant sent, and how it reads back.

const HOURS_24 = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const HOURS_12 = /^(0?[1-9]|1[0-2])(?::([0-5]\d))?\s*([ap])m$/i;
const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAYS = WEEK.map((day) => day.slice(0, 3));
const MOST_PRICE = 1_000_000;
const MOST_QTY = 10_000_000;
const MOMENT = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const blank = (value) => value === null || value === undefined || value === "";
const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const clip = (text, max) => {
  const line = String(text ?? "").replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};

// Dates such as 2027-02-31 pass a pattern and still don't exist.
export function realDate(value) {
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
}

// Exactly one time as HH:MM. A range or a time zone would be read wrongly, so it's refused.
export function clockTime(key, value, end = "The event's end time goes in \"ends\" in event.location.") {
  if (blank(value)) return "";
  const text = String(value).trim();
  const [, hour, minute = "00", half] = HOURS_24.exec(text) || HOURS_12.exec(text) || [];
  if (!hour) throw refuse(`${key} must be one time, such as 19:00, 7pm or 7:30 PM, without a range or a time zone. ${end}`);
  const at = half ? (Number(hour) % 12) + (half.toLowerCase() === "p" ? 12 : 0) : Number(hour);
  return `${String(at).padStart(2, "0")}:${minute}`;
}

const ZONES = new Map([...Intl.supportedValuesOf("timeZone"), "UTC"].map((zone) => [zone.toLowerCase(), zone]));
const AREAS = new Set([...ZONES.values()].map((zone) => zone.split("/")[0]));

function knownZone(name) {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export const sameZone = (a, b) => Boolean(a && b) && knownZone(a) === knownZone(b);

// Area/City only. Short names such as BST or EST mean different places and don't follow summer time.
export function timeZone(value) {
  const given = String(value ?? "").trim().replace(/\s+/g, "_").toLowerCase();
  if (ZONES.has(given)) return ZONES.get(given);
  // Newer names of a listed zone, such as Europe/Kyiv and Asia/Kolkata, aren't in the list themselves.
  const name = given.replace(/(^|[/_-])[a-z]/g, (start) => start.toUpperCase());
  if (name.includes("/") && AREAS.has(name.split("/")[0]) && knownZone(name)) return name;
  throw refuse(`"${clip(value, 60)}" isn't a time zone we can use. Give the area and a large city in the same zone, such as Europe/London or America/New_York.`);
}

const choiceText = (option) => `${option.value} (${[option.label, option.detail].filter(Boolean).join(": ")})`;
const nameOf = (field, id) => field.options?.find((option) => String(option.value) === String(id))?.label ?? "one that's gone";

export function takes(field) {
  const range = [field.min != null ? `from ${field.min}` : "", field.max != null ? `up to ${field.max}` : ""].filter(Boolean).join(" ");
  const kinds = {
    text: "text", textarea: "long text", switch: "true or false", list: "list of text", days: `list of ${DAYS.join(", ")}`, amounts: "list of numbers above 0, without a currency sign", money: "number, without a currency sign", email: "email address", url: "web address", image: "image address",
    date: "YYYY-MM-DD", time: "HH:MM", clock: "HH:MM", moment: "YYYY-MM-DDTHH:MM", number: `number ${range}`.trim(), price: "number, 0 means free", qty: "whole number, 0 means unlimited",
    choices: "list of { label, price }, price 0 means no extra cost",
    links: `list of { label, url, style }, style is ${CTA_STYLES.map((style) => style.key).join(", ")}. Send the whole list; one left out is taken away`,
  };
  if (field.library) return `${field.type === "picks" ? "list of ids from" : "id of one, empty for none:"} ${field.options?.map(choiceText).join("; ") || "nothing yet, because the project has none"}`;
  return field.type === "select" ? `one of ${field.options.map((option) => `${option.value}${option.label !== option.value ? ` (${option.label})` : ""}`).join(", ")}` : kinds[field.type] || field.type;
}

const SWITCH = { on: true, yes: true, off: false, no: false };

function pickOption(field, value) {
  const wanted = String(value ?? "").trim().toLowerCase();
  const option = field.options.find((item) => String(item.value).toLowerCase() === wanted) || field.options.find((item) => String(item.label).toLowerCase() === wanted);
  if (!option) throw refuse(`${field.key} must be ${takes(field)}.`);
  return option.value;
}

const MEANS = { price: ", and 0 means free", qty: ", and 0 means unlimited" };

// A missing price is a question for the person, never a zero.
export function amount(key, value, type = "money") {
  const number = coerce("number", value);
  const [whole, most] = type === "qty" ? [true, MOST_QTY] : [false, MOST_PRICE];
  if (typeof number !== "number" || !Number.isFinite(number)) throw refuse(`${key} must be a number${MEANS[type] || " without a currency sign"}. If the person hasn't said, ask them.`);
  if (number < 0 || number > most) throw refuse(`${key} must be from 0 to ${most}.`);
  if (whole && !Number.isInteger(number)) throw refuse(`${key} must be a whole number.`);
  if (Math.round(number * 100) / 100 !== number) throw refuse(`${key} can have at most two decimals.`);
  return number;
}

function listed(field, value) {
  const list = coerce("array", value);
  if (!Array.isArray(list) || list.length > 20) throw refuse(`${field.key} must be a ${takes(field)}, 20 at most.`);
  return list;
}

function amounts(field, value) {
  const numbers = listed(field, value).map((item) => amount(`Each of ${field.key}`, item));
  if (numbers.includes(0)) throw refuse(`Each of ${field.key} must be above 0.`);
  return [...new Set(numbers)];
}

function days(field, value) {
  const picked = listed(field, value).map((item) => {
    const name = String(item).trim().toLowerCase();
    return name.length < 3 ? -1 : WEEK.findIndex((day) => day.toLowerCase().startsWith(name));
  });
  if (picked.includes(-1)) throw refuse(`${field.key} must be a ${takes(field)}.`);
  return DAYS.filter((_, i) => picked.includes(i));
}

const MOST_LINKS = 8;

function links(field, value) {
  const list = listed(field, value);
  if (list.length > MOST_LINKS) throw refuse(`${field.key} can hold at most ${MOST_LINKS}.`);
  return list.map((item) => {
    const [label, url] = [String(item?.label ?? "").trim(), String(item?.url ?? "").trim()];
    if (!label || !ctaHref(url)) throw refuse(`Each of ${field.key} needs a label and a url, such as https://example.com, mailto:name@example.com or tel:+441234567890.`);
    if (label.length > 60) throw refuse("A label can be at most 60 characters.");
    const style = item.style === undefined ? "outline" : pickOption({ key: "style", type: "select", options: CTA_STYLES.map(({ key, label: name }) => ({ value: key, label: name })) }, item.style);
    return { label, url, style };
  });
}

function picks(field, value) {
  const list = coerce("array", value);
  if (!Array.isArray(list)) throw refuse(`${field.key} must be a ${takes(field)}.`);
  return [...new Set(list.map((item) => pickOption(field, item)))];
}

export function cleanValue(group, field, raw) {
  switch (field.type) {
    case "pick":
      return blank(raw) ? null : pickOption(field, raw);
    case "picks":
      return picks(field, raw);
    case "links":
      return links(field, raw);
    case "price":
    case "qty":
      return amount(field.key, raw, field.type);
    case "money":
      return blank(raw) ? null : amount(field.key, raw);
    case "amounts":
      return amounts(field, raw);
    case "days":
      return days(field, raw);
    case "select":
      return pickOption(field, raw);
    case "switch":
      return fieldValue(field, SWITCH[String(raw).toLowerCase()] ?? coerce("boolean", raw));
    case "clock":
      return clockTime(field.key, raw, "An item's end time goes in its description.");
    case "time":
      return clockTime(field.key, raw);
    case "moment":
      if (blank(raw)) return "";
      if (!MOMENT.test(raw) || !realDate(String(raw).slice(0, 10))) throw refuse(`${field.key} must be a date and time such as 2027-05-05T19:00.`);
      return raw;
    case "date":
      if (!blank(raw) && !realDate(String(raw))) throw refuse(`${field.key} must be a real date such as 2027-05-05.`);
      return fieldValue(field, raw);
    case "list":
      return fieldValue(field, Array.isArray(raw) ? raw.map((item) => coerce("string", item)) : raw);
    case "number":
      return fieldValue({ ...field, label: field.key }, coerce("number", raw));
    default:
      return fieldValue({ ...field, label: field.key }, coerce("string", raw), group.engine);
  }
}

// Unknown names are answered with the real ones, so the next try can be right.
export function knownFields(group, input) {
  return Object.keys(input).map((key) => {
    const field = group.fields.find((item) => item.key === key);
    if (!field) throw refuse(`${group.id} has no "${clip(key, 60)}". It has: ${group.fields.map((item) => item.key).join(", ")}.`);
    return field;
  });
}

export function cleanFields(group, input) {
  const out = {};
  for (const field of knownFields(group, input)) {
    const { key } = field;
    const raw = input[key];
    if (field.type !== "choices") out[key] = cleanValue(group, field, raw);
    else if (Array.isArray(raw) && raw.length && raw.every(isObject)) out[key] = raw;
    else throw refuse(`${key} must be a ${takes(field)}.`);
  }
  return out;
}

const format = (options) => (date) => new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
export const longDate = format({ day: "numeric", month: "long", year: "numeric" });
export const weekday = format({ weekday: "long" });

// A new value in the list of changes the person reads.
export function told(field, value, options) {
  if (field.type === "date" && value) return longDate(value);
  if (field.type === "moment" && value) return `${longDate(value.slice(0, 10))}, ${value.slice(11)}`;
  return blank(value) && !field.private ? "cleared" : show(field, value, options);
}

// How a value reads to the assistant. Private ones only say whether they are set.
export function show(field, value, { max = 80, whole = false } = {}) {
  if (field.private) return blank(value) ? "not set" : "set";
  if (field.type === "switch") return value === true ? "on" : value === false ? "off" : "not set";
  if (field.library && !blank(value)) return clip([value].flat().map((id) => nameOf(field, id)).join(", "), max) || "none";
  if (field.type === "links") return Array.isArray(value) && value.length ? clip(value.map((link) => `${link.label} (${link.url})`).join(", "), max) : "none";
  if (Array.isArray(value)) return value.length ? clip(value.join(", "), max) : "none";
  if (blank(value)) return "not set";
  if (field.type === "select") return field.options.find((option) => String(option.value) === String(value))?.label ?? String(value);
  if (typeof value === "object") return "set";
  return whole ? String(value).slice(0, max) : clip(value, max);
}
