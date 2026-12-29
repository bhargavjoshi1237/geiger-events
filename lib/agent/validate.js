import { refuse } from "./refuse.js";

// Checks a call's input against its tool's schema. A model can send broken, cut off or half right input, so every problem is named in words.

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const NAMES = { string: "text", integer: "a whole number", number: "a number", boolean: "true or false", array: "a list", object: "an object" };
const NUMERIC = /^-?\d+(\.\d+)?$/;

// A list or object wrapped in quotes is a common slip of small models.
function unwrap(value) {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

// "25" for a number and 25 for text are clear enough to accept.
export function coerce(type, value) {
  if ((type === "array" || type === "object") && typeof value === "string" && /^\s*[[{]/.test(value)) return unwrap(value);
  if ((type === "number" || type === "integer") && typeof value === "string" && NUMERIC.test(value.trim())) return Number(value);
  if (type === "string" && typeof value === "number" && Number.isFinite(value)) return String(value);
  if (type === "boolean" && (value === "true" || value === "false")) return value === "true";
  return value;
}

const FITS = {
  string: (value) => typeof value === "string",
  number: (value) => Number.isFinite(value),
  integer: Number.isInteger,
  boolean: (value) => typeof value === "boolean",
  array: Array.isArray,
  object: isObject,
};

// "tickets" for "event.tickets" and "in-person" for "In-person" can only mean one thing.
const nearest = (choices, value) => choices.find((item) => item === value) ?? choices.find((item) => [item.toLowerCase(), item.toLowerCase().replace(/^event\./, "")].includes(String(value).toLowerCase()));

function check(schema, raw, at) {
  const value = schema.enum ? (nearest(schema.enum, raw) ?? raw) : coerce(schema.type, raw);
  if (!FITS[schema.type](value)) throw refuse(`${at} must be ${NAMES[schema.type]}.`);
  if (schema.enum && !schema.enum.includes(value)) throw refuse(`${at} must be one of: ${schema.enum.join(", ")}.`);
  if (schema.maxLength && value.length > schema.maxLength) throw refuse(`${at} must be ${schema.maxLength} characters or fewer.`);
  if (schema.type === "array") {
    if (schema.minItems && value.length < schema.minItems) throw refuse(`${at} needs at least ${schema.minItems}.`);
    if (schema.maxItems && value.length > schema.maxItems) throw refuse(`${at} can hold at most ${schema.maxItems}. Send the rest in another call.`);
    return schema.items ? value.map((item, i) => check(schema.items, item, `${at}[${i + 1}]`)) : value;
  }
  return schema.type === "object" && schema.properties ? checkObject(schema, value, at) : value;
}

function checkObject(schema, value, at) {
  const missing = (schema.required || []).filter((key) => value[key] === undefined || value[key] === null);
  if (missing.length) throw refuse(`${at} needs ${missing.join(", ")}.`);
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    const property = Object.hasOwn(schema.properties, key) ? schema.properties[key] : null;
    if (!property && schema.additionalProperties === false) throw refuse(`${at} doesn't take "${key}". It takes: ${Object.keys(schema.properties).join(", ") || "nothing"}.`);
    // A null for something optional means it was left out.
    if (property && (item === null || item === undefined)) continue;
    out[key] = property ? check(property, item, key) : item;
  }
  return out;
}

// The database can't store a null character or half of an emoji.
function storable(value) {
  if (typeof value === "string") return value.replaceAll("\0", "").toWellFormed();
  if (Array.isArray(value)) return value.map(storable);
  return isObject(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, storable(item)])) : value;
}

export function checkInput(tool, input) {
  if (isObject(input) && "INVALID_JSON" in input) throw refuse(`The call was cut off or wasn't valid JSON, so nothing happened. Send ${tool.name} again, with fewer items if it was long.`);
  if (input !== undefined && input !== null && !isObject(input)) throw refuse(`${tool.name} takes an object.`);
  return checkObject(tool.input_schema, storable(input || {}), tool.name);
}
