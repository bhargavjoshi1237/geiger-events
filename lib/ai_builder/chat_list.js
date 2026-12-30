import { titleFor } from "./message.js";

// How saved chats are named, dated and grouped in the list.

export const UNTITLED = "Untitled Chat";

// Chats from before names were saved come with their first message instead.
export const titleOf = (chat) => titleFor({ text: chat?.title || "" }) || UNTITLED;

const DAY = 86_400_000;
const startOfDay = (time) => new Date(time).setHours(0, 0, 0, 0);
const daysAgo = (value, now) => Math.round((startOfDay(now) - startOfDay(value)) / DAY);

const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

export function metaOf({ updatedAt, messages }, now = Date.now()) {
  const when = daysAgo(updatedAt, now) < 1 ? clock.format(new Date(updatedAt)) : date.format(new Date(updatedAt));
  return `${when} · ${messages} ${messages === 1 ? "message" : "messages"}`;
}

const GROUPS = [
  ["Pinned", (chat) => chat.pinned],
  ["Today", (chat, days) => days < 1],
  ["Yesterday", (chat, days) => days === 1],
  ["Last 7 Days", (chat, days) => days < 7],
  ["Older", () => true],
];

// Newest first within each group, and only groups with something in them.
export function groupChats(chats, search = "", now = Date.now()) {
  const term = search.trim().toLowerCase();
  const found = chats.filter((chat) => titleOf(chat).toLowerCase().includes(term)).toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const groups = GROUPS.map(([label]) => ({ label, items: [] }));
  for (const chat of found) groups[GROUPS.findIndex(([, belongs]) => belongs(chat, daysAgo(chat.updatedAt, now)))].items.push(chat);
  return groups.filter((group) => group.items.length);
}
