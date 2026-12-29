// The private checklist on a draft: what was filled in, where it came from and what still needs a person. Lives in event meta `draftCheck`.

export const MARKS = {
  said: "You told us",
  found: "Found in your file",
  suggested: "Our suggestion",
  needed: "Needs your answer",
  carried: "From your past event",
};

// Raised by the events_draft_check trigger when a draft with open items is published.
export const DRAFT_CHECK_SQLSTATE = "DC001";
export const DRAFT_CHECK_MESSAGE = "Finish Check Your Draft on the dashboard before publishing this event.";

const isAt = (step, item, index) => (step.startsWith("#") ? String(item?.id) === step.slice(1) : String(index) === step);

// Follows a stored path through the event; "#id" picks the list item with that id.
export function readPath(source, path) {
  let at = source;
  for (const step of path || []) {
    if (at === null || at === undefined) return undefined;
    at = step.startsWith("#") ? (Array.isArray(at) ? at.find((item, i) => isAt(step, item, i)) : undefined) : at[step];
  }
  return at;
}

// A copy of `source` with the value at `path` replaced.
export function writePath(source, [step, ...rest], value) {
  if (step === undefined) return value;
  if (Array.isArray(source)) return source.map((item, i) => (isAt(step, item, i) ? writePath(item, rest, value) : item));
  return { ...source, [step]: writePath(source?.[step], rest, value) };
}

// An item without an id is known only by its place in the list, which shifts when another one goes, so its whole list is searched.
const searched = (path) => {
  const at = path.findIndex((step) => /^\d+$/.test(step));
  return at === -1 ? path : path.slice(0, at);
};
const holds = (value, part) =>
  typeof value === "string" ? value.includes(part) : Boolean(value) && typeof value === "object" && Object.values(value).some((inner) => holds(inner, part));

const flat = (value) => (value === undefined || value === null || value === "" ? null : JSON.stringify(value));

function settled(item, event) {
  if (!item.path || item.changed) return false;
  // `find` holds the flagged words or link: the rest of the text may change without settling anything.
  if (item.find) {
    const text = readPath(event, searched(item.path));
    return !item.find.some((part) => holds(text, part));
  }
  const value = readPath(event, item.path);
  // A cleared date has nothing left to answer once the ticket or slot it sat on is gone.
  if (item.old && readPath(event, item.path.slice(0, -1)) === undefined) return true;
  const now = flat(value);
  if (now === flat(item.was)) return false;
  return item.mark === "needed" ? now !== null : true;
}

// Closes every item whose value on the event has since been changed; returns the same object when nothing moved.
export function syncCheck(check, event) {
  if (!Array.isArray(check?.items)) return check;
  let moved = false;
  const items = check.items.map((item) => {
    if (!settled(item, event)) return item;
    moved = true;
    return { ...item, state: "done", changed: true };
  });
  return moved ? { ...check, items } : check;
}

// An item that needs an answer can only be waved through when it is optional.
const canClose = (item) => item.mark !== "needed" || item.optional;

export function closeItems(check, ids) {
  const picked = new Set(ids);
  return { ...check, items: check.items.map((item) => (picked.has(item.id) && canClose(item) ? { ...item, state: "done" } : item)) };
}

export const openItems = (check) => (check?.items || []).filter((item) => item.blocking && item.state === "open");

// What the final look confirms. The events_draft_check trigger builds the same four values from the row, so change both together.
const factsOf = (event) => ({
  date: event?.date || null,
  time: event?.time || null,
  timezone: event?.timezone || "Europe/London",
  venue: event?.venue || null,
  currency: String(event?.payments?.currency || "usd").toLowerCase(),
  prices: (Array.isArray(event?.tickets) ? event.tickets : []).map((ticket) => ticket?.price).filter((price) => price !== undefined),
});

export const confirmFacts = (check, event) => ({ ...check, final: "done", confirmed: factsOf(event) });

// Compared one by one: the database doesn't keep the order of keys.
export function isConfirmed(check, event) {
  return check?.final === "done" && Object.entries(factsOf(event)).every(([key, value]) => JSON.stringify(check.confirmed?.[key]) === JSON.stringify(value));
}

export const blocksPublishing = (check, event) => Boolean(check) && (openItems(check).length > 0 || !isConfirmed(check, event));

export const leavesDraft = (from, to) => (from || "Draft") === "Draft" && to !== "Draft";

// Items in the order they were found, bundled under their group heading.
export function groupItems(items) {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group).push(item);
  }
  return [...groups].map(([group, list]) => ({ group, items: list }));
}
