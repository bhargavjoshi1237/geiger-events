import { parseSettingsPatch, settingsView } from "../control/settings_engine.js";
import { diffObject, same } from "./edits.js";
import { findGroup } from "./groups.js";
import { listItems } from "./lists.js";
import { refuse } from "./refuse.js";
import { cleanFields, show, takes, told } from "./values.js";

// Settings groups that hold single values, and how any group reads as text.

export function groupOrRefuse(id) {
  const group = findGroup(id);
  if (!group) throw refuse(`There is no settings group "${id}". Use find_settings to look for the right one.`);
  return group;
}

export function planSettings(row, { id, values }) {
  const group = groupOrRefuse(id);
  if (group.shape === "list") throw refuse(`${group.id} is a list. Use update_list for it.`);
  const stored = row.metadata?.[group.key];
  const given = cleanFields(group, values);
  if (!Object.keys(given).length) throw refuse(`Say what to change. ${group.id} has: ${group.fields.map((field) => field.key).join(", ")}.`);
  const now = settingsView(group.engine, stored);
  const changed = Object.fromEntries(Object.entries(given).filter(([key, value]) => !same(now[key] ?? "", value ?? "")));
  const lines = Object.keys(changed).map((key) => {
    const field = group.fields.find((item) => item.key === key);
    return { text: `${field.label}: ${told(field, given[key])}` };
  });
  const off = group.feature && row.metadata?.ticketRules?.[group.feature] !== true;
  const notes = off ? [`This only counts once ${group.feature} is on in event.ticketRules, and it's off now.`] : [];
  const about = { target: group.id, title: group.title, section: group.section, lines, notes };
  if (!lines.length) return { ...about, edits: [] };
  const next = parseSettingsPatch(group.engine, { config: changed }, stored);
  const path = ["metadata", group.key];
  return { ...about, edits: group.shape === "value" ? [{ path, value: next }] : diffObject(path, stored, next) };
}

// A group with its fields, what each takes and what it is now. `whole` keeps line breaks, for text that is about to be rewritten.
export function groupText(group, row, { max = 200, whole = false } = {}) {
  const stored = row.metadata?.[group.key];
  const head = `${group.id}: ${group.title}. ${group.description}`;
  if (group.shape === "list") {
    const items = listItems(group, stored);
    return [
      head,
      `  A list, changed with update_list. Each item has ${group.fields.map((field) => `${field.key} (${takes(field)})`).join("; ")}.${group.required.length ? ` New items need ${group.required.join(", ")}.` : ""}`,
      ...(items.length ? items.map((item) => `  [${item.id}] ${itemText(group, item, { max, whole })}`) : ["  It's empty."]),
    ].join("\n");
  }
  const now = settingsView(group.engine, stored);
  return [head, ...group.fields.map((field) => `  ${field.key} (${takes(field)}) ${field.label}: ${show(field, now[field.key], { max, whole })}${field.hint ? `. ${field.hint}` : ""}`)].join("\n");
}

const filled = (value) => value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && !value.length);

export function itemText(group, item, options) {
  return group.fields
    .filter((field) => filled(item[field.key]))
    .map((field) => `${field.key}: ${field.type === "choices" ? item[field.key].map((option) => `${option.label} (price ${Number(option.price) || 0})`).join(", ") : show(field, item[field.key], options)}`)
    .join("; ");
}
