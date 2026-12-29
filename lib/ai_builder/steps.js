import { findScreen } from "./sections.js";

// What each tool call is called in the chat: while it runs, and once it has.

const quote = (value) => (typeof value === "string" && value.trim() ? value.trim() : "");
const host = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "the link";
  }
};

const BASICS = { name: "name", type: "format", date: "date", time: "time", timezone: "time zone", venue: "venue", address: "address", city: "city", capacity: "capacity", organizer: "organizer", summary: "summary" };

function basics(input) {
  const names = Object.keys(input).filter((key) => BASICS[key]).map((key) => BASICS[key]);
  if (!names.length) return "event details";
  return names.length > 2 ? `${names.slice(0, 2).join(", ")} and more` : names.join(" and ");
}

const group = (id) => String(id || "").split(".").pop().replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase() || "settings";

const LABELS = {
  list_events: (input) => (quote(input.search) ? [`Looking for "${quote(input.search)}" in your events`, `Looked for "${quote(input.search)}" in your events`] : ["Looking through your events", "Looked through your events"]),
  read_event: (input) => (input.eventId ? ["Reading another event", "Read another event"] : ["Reading this event", "Read this event"]),
  find_settings: (input) => [`Looking for ${quote(input.search) || "a"} settings`, `Looked for ${quote(input.search) || "a"} settings`],
  read_settings: (input) => {
    const names = (Array.isArray(input.ids) ? input.ids : []).slice(0, 3).map(group).join(", ") || "settings";
    return [`Reading ${names}`, `Read ${names}`];
  },
  read_link: (input) => [`Reading ${host(input.url)}`, `Read ${host(input.url)}`],
  update_basics: (input) => [`Setting the ${basics(input)}`, `Set the ${basics(input)}`],
  update_settings: (input) => [`Changing ${group(input.id)}`, `Changed ${group(input.id)}`],
  update_list: (input) => [`Updating ${group(input.id)}`, `Updated ${group(input.id)}`],
  update_design: () => ["Changing the page design", "Changed the page design"],
  ask_options: () => ["Asking you", "Asked you"],
  open_screen: (input) => {
    const label = findScreen(input.section)?.label || "a section";
    return [`Opening ${label}`, `Opened ${label}`];
  },
  show_section: (input) => {
    const label = findScreen(input.section)?.label || "a section";
    return [`Showing ${label}`, `Showed ${label}`];
  },
  offer_publish: () => ["Getting the publish checklist", "Ready for your final check"],
};

export function stepLabel(name, input, done) {
  const safe = input && typeof input === "object" ? input : {};
  const pair = LABELS[name]?.(safe) ?? ["Working on it", "Done"];
  return pair[done ? 1 : 0];
}

export const endLabel = (name, input, failed) => (failed ? `${stepLabel(name, input, false)} didn't work` : stepLabel(name, input, true));

// Shown before the model has finished writing the call, when its input isn't known yet.
export const startingLabel = (name) => (name?.startsWith("update_") ? "Preparing a change" : stepLabel(name, {}, false));
