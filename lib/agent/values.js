import { fieldValue } from "../control/records_engine.js";
import { isClockTime, parseTimeInput } from "../events/schedule_items.js";
import { refuse } from "./refuse.js";
import { coerce } from "./validate.js";

// One setting's value: what it may be, in words, the check on what the assistant sent, and how it reads back.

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

export function takes(field) {
  const range = [field.min != null ? `from ${field.min}` : "", field.max != null ? `up to ${field.max}` : ""].filter(Boolean).join(" ");
  const kinds = {
    text: "text", textarea: "long text", switch: "true or false", list: "list of text", email: "email address", url: "web address", image: "image address",
    date: "YYYY-MM-DD", time: "HH:MM", clock: "HH:MM", moment: "YYYY-MM-DDTHH:MM", number: `number ${range}`.trim(), price: "number, 0 means free", qty: "whole number, 0 means unlimited",
    choices: "list of { label, price }, price 0 means no extra cost",
  };
  return field.type === "select" ? `one of ${field.options.map((option) => `${option.value}${option.label !== option.value ? ` (${option.label})` : ""}`).join(", ")}` : kinds[field.type] || field.type;
}

const SWITCH = { on: true, yes: true, off: false, no: false };

function pickOption(field, value) {
  const wanted = String(value ?? "").trim().toLowerCase();
  const option = field.options.find((item) => String(item.value).toLowerCase() === wanted) || field.options.find((item) => String(item.label).toLowerCase() === wanted);
  if (!option) throw refuse(`${field.key} must be ${takes(field)}.`);
  return option.value;
}

function clock(field, value) {
  if (blank(value)) return "";
  const time = parseTimeInput(value);
  if (!time || !isClockTime(time)) throw refuse(`${field.key} must be a time such as 19:00.`);
  return time;
}

// A missing price is a question for the person, never a zero.
function amount(field, value) {
  const meaning = field.type === "price" ? "0 means free" : "0 means unlimited";
  const number = coerce("number", value);
  if (typeof number !== "number" || !Number.isFinite(number)) throw refuse(`${field.key} must be a number, and ${meaning}. If the person hasn't said, ask them.`);
  return number;
}

export function cleanValue(group, field, raw) {
  switch (field.type) {
    case "price":
    case "qty":
      return amount(field, raw);
    case "select":
      return pickOption(field, raw);
    case "switch":
      return fieldValue(field, SWITCH[String(raw).toLowerCase()] ?? coerce("boolean", raw));
    case "clock":
      return clock(field, raw);
    case "time":
      return clock(field, raw);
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
  if (Array.isArray(value)) return value.length ? clip(value.join(", "), max) : "none";
  if (blank(value)) return "not set";
  if (field.type === "select") return field.options.find((option) => String(option.value) === String(value))?.label ?? String(value);
  if (typeof value === "object") return "set";
  return whole ? String(value).slice(0, max) : clip(value, max);
}
