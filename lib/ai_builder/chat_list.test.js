import test from "node:test";
import assert from "node:assert/strict";

import { groupChats, metaOf, titleOf } from "./chat_list.js";

const now = new Date(2026, 11, 30, 15, 0).getTime();
const at = (days, hour = 9) => new Date(2026, 11, 30 - days, hour, 5).toISOString();

test("chats are grouped by day, pinned ones first, newest on top", () => {
  const chats = [{ id: "a", title: "Gala", updatedAt: at(0) }, { id: "b", title: "Tickets", updatedAt: at(0, 11) }, { id: "c", title: "Old gala", updatedAt: at(1, 23) }, { id: "d", title: "Plan", updatedAt: at(40), pinned: true }, { id: "e", title: "Venue", updatedAt: at(6) }, { id: "f", title: "Ideas", updatedAt: at(7) }];
  const seen = (search) => groupChats(chats, search, now).map(({ label, items }) => [label, items.map(({ id }) => id).join("")]);
  assert.deepEqual(seen(""), [["Pinned", "d"], ["Today", "ba"], ["Yesterday", "c"], ["Last 7 Days", "e"], ["Older", "f"]]);
  assert.deepEqual(seen(" GALA "), [["Today", "a"], ["Yesterday", "c"]]);
});

test("a row says when the chat was last used and how long it is", () => {
  assert.match(metaOf({ updatedAt: at(0), messages: 1 }, now), /^9:05.AM · 1 message$/);
  assert.equal(metaOf({ updatedAt: at(3), messages: 4 }, now), "Dec 27 · 4 messages");
});

test("a chat without a name shows its first message, or says it has none", () => {
  assert.equal(titleOf({ title: 'Make this\n\n<attached name="a.pdf">\nDoors 7pm\n</attached>' }), "Make this");
  assert.equal(titleOf({ title: null }), "Untitled Chat");
});
