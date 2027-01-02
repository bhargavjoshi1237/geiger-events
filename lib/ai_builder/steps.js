import { partOf } from "./look.js";
import { editorFor, findScreen } from "./sections.js";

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
  read_event: (input) => (input.eventId ? ["Opening your other event", "Opened your other event"] : ["Looking over your event", "Looked over your event"]),
  find_settings: (input) => (quote(input.search) ? [`Looking for "${quote(input.search)}" in the settings`, `Looked for "${quote(input.search)}" in the settings`] : ["Finding the right setting", "Found the right setting"]),
  read_settings: (input) => {
    const names = (Array.isArray(input.ids) ? input.ids : []).slice(0, 3).map(group).join(", ") || "settings";
    return [`Checking ${names}`, `Checked ${names}`];
  },
  read_link: (input) => [`Reading ${host(input.url)}`, `Read ${host(input.url)}`],
  read_colours: (input) => (input.picture === "logo" ? ["Picking colours from your logo", "Picked colours from your logo"] : ["Picking colours from your cover", "Picked colours from your cover"]),
  update_basics: (input) => [`Setting the ${basics(input)}`, `Set the ${basics(input)}`],
  update_settings: (input) => [`Changing ${group(input.id)}`, `Changed ${group(input.id)}`],
  update_list: (input) => [`Updating ${group(input.id)}`, `Updated ${group(input.id)}`],
  update_design: () => ["Changing the page design", "Changed the page design"],
  update_phone: () => ["Changing the phone page", "Changed the phone page"],
  update_blocks: (input) => {
    const count = ["add", "change", "remove"].filter((key) => input[key]?.length);
    return count.length === 1 && count[0] === "add" ? ["Adding to the page", "Added to the page"] : count.length === 1 && count[0] === "remove" ? ["Taking something off the page", "Took something off the page"] : ["Changing what's on the page", "Changed what's on the page"];
  },
  place_picture: (input) => {
    const where = { cover: "as the cover", gallery: "in the gallery", logo: "as the logo", background: "behind the page", guest: "on a guest", schedule: "on a session" }[input.place] || "on the page";
    return [`Putting your picture ${where}`, `Put your picture ${where}`];
  },
  translate_page: ({ language = "another language", remove, written }) => {
    if (remove) return [`Taking ${language} off the page`, `Took ${language} off the page`];
    return written ? [`Setting the page's language to ${language}`, `Set the page's language to ${language}`] : [`Translating into ${language}`, `Translated into ${language}`];
  },
  ask_options: () => ["Asking you", "Asked you"],
  open_screen: (input) => {
    const label = findScreen(input.section)?.label || "a section";
    return [`Opening ${label}`, `Opened ${label}`];
  },
  show_section: (input) => {
    const label = findScreen(input.section)?.label || "a section";
    return [`Showing ${label}`, `Showed ${label}`];
  },
  look_at_page: () => ["Looking at the page", "Looked at the page"],
  take_pictures: (input) => {
    const names = [input.sections ?? []].flat();
    const what = names.length !== 1 ? "" : names[0] === "top" ? "the top of the page" : findScreen(editorFor(partOf(names[0])))?.label;
    return what ? [`Taking a picture of ${what}`, `Took a picture of ${what}`] : ["Taking pictures of the page", "Took pictures of the page"];
  },
  save_version: () => ["Saving a version", "Saved a version"],
  offer_version: () => ["Offering to save a version", "Offered to save a version"],
  offer_publish: () => ["Getting the publish checklist", "Ready for your final check"],
};

export function stepLabel(name, input, done) {
  const safe = input && typeof input === "object" ? input : {};
  const pair = LABELS[name]?.(safe) ?? ["Working on it", "Done"];
  return pair[done ? 1 : 0];
}

export const endLabel = (name, input, failed) => (failed ? `${stepLabel(name, input, false)} didn't work` : stepLabel(name, input, true));

// What a finished step found, when that says more than its name.
export function stepNote(name, content, failed) {
  if (name !== "read_colours" || failed) return undefined;
  const names = [...String(content).split("\n")[0].matchAll(/\(([^,()]+), \d+%\)/g)].map((match) => match[1]);
  const text = [...new Set(names)].slice(0, 4).join(", ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : undefined;
}

// One line for a run of steps that has ended: a single step by its name, several by how many.
export function stepsTitle(steps) {
  const text = steps.length === 1 ? steps[0].label : `${steps.length} steps`;
  if (steps.at(-1).state === "stopped") return `${text}, stopped`;
  const failed = steps.filter((step) => step.state === "failed").length;
  return failed && steps.length > 1 ? `${text}, ${failed} ${failed === 1 ? "problem" : "problems"}` : text;
}

// Under a second isn't worth a number.
export function timeText(ms) {
  const seconds = Math.floor((ms || 0) / 1000);
  if (seconds < 1) return "";
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

// Shown before the model has finished writing the call, when its input isn't known yet.
export const startingLabel = (name) => (name?.startsWith("update_") ? "Preparing a change" : stepLabel(name, {}, false));
