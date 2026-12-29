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

// Same list as the trigger: these statuses never put a draft in front of the public.
const STAYS_PRIVATE = ["Draft", "Ended", "Cancelled"];

// Follows a stored path through the event; "#id" picks the list item with that id.
export function readPath(source, path) {
  let at = source;
  for (const step of path || []) {
    if (at === null || at === undefined) return undefined;
    at = step.startsWith("#")
      ? (Array.isArray(at) ? at.find((item) => String(item?.id) === step.slice(1)) : undefined)
      : at[step];
  }
  return at;
}

const flat = (value) => (value === undefined || value === null || value === "" ? null : JSON.stringify(value));

function settled(item, event) {
  if (!item.path || item.changed) return false;
  const now = flat(readPath(event, item.path));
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

export function closeItems(check, ids) {
  const picked = new Set(ids);
  return { ...check, items: check.items.map((item) => (picked.has(item.id) ? { ...item, state: "done" } : item)) };
}

export const openItems = (check) => (check?.items || []).filter((item) => item.blocking && item.state === "open");

export const blocksPublishing = (check) => Boolean(check) && (openItems(check).length > 0 || check.final !== "done");

export const leavesDraft = (from, to) => (from || "Draft") === "Draft" && !STAYS_PRIVATE.includes(to);

// Items in the order they were found, bundled under their group heading.
export function groupItems(items) {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group).push(item);
  }
  return [...groups].map(([group, list]) => ({ group, items: list }));
}
