import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createChats } from "./chats.js";

const START = { type: "start" };
const DONE = { type: "done", stop: "end_turn", calls: [], charged: 1 };

// Saved chats live in `saved`; a reply waits until `finish()` when `slow` is set.
function setup({ saved = {} } = {}) {
  const asked = [];
  const sent = [];
  const rows = [];
  const waiting = [];
  let made = 0;
  const world = { slow: false };
  const api = {
    open: async ({ sessionId, resume, modelId }) => {
      if (world.down) throw new Error("No connection.");
      asked.push(["open", sessionId || (resume ? "latest" : "new"), modelId].filter(Boolean));
      const id = sessionId || (resume && Object.keys(saved)[0]) || `new-${(made += 1)}`;
      return { sessionId: id, token: "t", expiresAt: new Date(Date.now() + 1800000).toISOString(), credits: { left: 9 }, model: { id: "small" }, messages: saved[id] || [], changes: [] };
    },
    async *step({ session, body }) {
      sent.push([session.sessionId, body.kind, body.text]);
      yield START;
      if (world.slow) await new Promise((next) => waiting.push(next));
      yield world.reply?.() ?? DONE;
    },
    tool: async () => ({ content: "Saved.", row: { id: "e" }, change: { id: "c", callId: "a", title: "Tickets" } }),
    chats: async () => ({ chats: Object.keys(saved).map((id) => ({ id, title: id })) }),
    manage: async ({ action, sessionId, ...more }) => {
      asked.push([action, sessionId, more.position].filter((value) => value !== undefined));
      if (action === "copy") {
        saved.copy = saved[sessionId];
        return { sessionId: "copy" };
      }
      if (action === "delete") delete saved[sessionId];
      return { ok: true };
    },
  };
  const page = { onRow: (row) => rows.push(row), openScreen: () => ({ content: "Opened." }), showSection: () => ({ content: "Shown." }) };
  const chats = createChats({ api, eventId: "e", hooks: page });
  return { chats, asked, sent, rows, world, finish: () => waiting.splice(0).forEach((next) => next()) };
}

const said = [{ position: 1, role: "user", content: [{ type: "text", text: "Hi" }] }, { position: 2, role: "assistant", content: [{ type: "text", text: "Hello." }] }];
const until = async (check) => {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((next) => setImmediate(next));
  assert.ok(check(), "never happened");
};
const shown = (chats) => chats.getState().runner.getState();

test("everything a reply can ask of the page reaches the page, and only from the chat on screen", async () => {
  const asked = readFileSync(new URL("./runner.js", import.meta.url), "utf8").matchAll(/\bhooks\.(\w+)/g);
  const names = [...new Set([...asked].map((match) => match[1]))];
  assert.ok(names.includes("takePictures"));
  let given;
  const reached = [];
  const page = Object.fromEntries(names.map((name) => [name, () => reached.push(name) && { content: name }]));
  const runner = { getState: () => ({ turns: [], phase: "ready" }), subscribe() {}, open: async () => {}, close: () => [] };
  const chats = createChats({ api: {}, eventId: "e", hooks: page, makeRunner: ({ hooks }) => {
    given ??= hooks;
    return runner;
  } });
  chats.begin({});
  for (const name of names) given[name]?.({});
  assert.deepEqual(reached, names);
  chats.start({ modelId: "large" });
  assert.equal(given.takePictures({}).is_error, true);
});

test("a chat keeps working while the person reads another, and is still there to go back to", async () => {
  const { chats, sent, world, finish, asked } = setup({ saved: { one: said, two: said } });
  await chats.begin({ resume: true });
  world.slow = true;
  chats.getState().runner.send({ text: "Go" });
  await until(() => sent.length);
  await chats.select("two");
  assert.equal(shown(chats).sessionId, "two");
  assert.deepEqual(chats.getState().open.one, { title: "Go", status: "working", used: true, ready: true });
  assert.equal(chats.working(), true);
  finish();
  await until(() => chats.getState().open.one.status === "");
  chats.select("one");
  assert.equal(shown(chats).turns.length, 2);
  assert.deepEqual(asked, [["open", "latest"], ["open", "two"]]);
});

test("a chat the person isn't looking at can't move their screen, and its changes reach the others", async () => {
  const { chats, sent, world, finish, rows } = setup({ saved: { one: said, two: said } });
  await chats.begin({ sessionId: "one" });
  world.slow = true;
  const replies = [{ ...DONE, stop: "tool_use", calls: [{ id: "a", name: "update_list", input: {} }, { id: "b", name: "open_screen", input: { section: "tickets" } }] }, DONE, DONE];
  world.reply = () => replies.shift();
  chats.getState().runner.send({ text: "Go" });
  await until(() => sent.length === 1);
  await chats.select("two");
  finish();
  await until(() => sent.length === 2);
  finish();
  await until(() => !chats.working());
  assert.equal(rows.length, 1);
  world.slow = false;
  chats.getState().runner.send({ text: "And?" });
  await until(() => sent.length === 3 && !chats.working());
  assert.match(sent[2][2], /<note>The event was changed in another chat\.<\/note>/);
  chats.select("one");
  assert.equal(shown(chats).turns.at(-1).parts.find((part) => part.id === "b").state, "failed");
});

test("a new chat starts only when there is something in this one, and can start with a message", async () => {
  const { chats, asked, sent } = setup();
  await chats.begin({ resume: true });
  assert.equal(chats.start(), undefined);
  await chats.start({ modelId: "big" });
  await chats.start({ items: [{ text: "From the full one", files: [] }] });
  await until(() => sent.length && !chats.working());
  assert.deepEqual(asked, [["open", "latest"], ["open", "new", "big"], ["open", "new"]]);
  assert.equal(sent[0][2], "From the full one");
  // The unused ones were put away.
  assert.deepEqual(Object.keys(chats.getState().open), ["new-3"]);
});

test("chats are renamed, pinned, copied and deleted, and the list keeps up", async () => {
  const { chats, asked } = setup({ saved: { one: said, two: said } });
  await chats.begin({ sessionId: "one" });
  await chats.load();
  await chats.rename("one", "Gala");
  await chats.pin("two", true);
  assert.deepEqual(chats.getState().saved, [{ id: "one", title: "Gala" }, { id: "two", title: "two", pinned: true }]);
  assert.equal(shown(chats).title, "Gala");
  await chats.copy("one", { position: 2 });
  assert.equal(shown(chats).sessionId, "copy");
  await chats.remove("copy");
  await until(() => shown(chats).phase === "ready");
  assert.deepEqual([shown(chats).sessionId, shown(chats).turns], ["new-1", []]);
  await chats.remove("two");
  chats.select("one");
  assert.equal(shown(chats).turns.length, 1);
  assert.deepEqual(asked.filter(([name]) => name !== "open"), [["rename", "one"], ["pin", "two"], ["copy", "one", 2], ["delete", "copy"], ["delete", "two"]]);
});

test("closing hands back what never went out, from every chat", async () => {
  const { chats, sent, world } = setup({ saved: { one: said, two: said } });
  await chats.begin({ sessionId: "one" });
  world.slow = true;
  chats.getState().runner.send({ text: "Go" });
  await until(() => sent.length);
  chats.getState().runner.send({ text: "And this" });
  await chats.select("two");
  assert.deepEqual(chats.close().map((item) => item.text), ["And this"]);
  await chats.begin({ sessionId: "two" });
  assert.equal(shown(chats).phase, "ready");
});

test("picking a chat twice while it opens shows the same one", async () => {
  const { chats, asked } = setup({ saved: { one: said, two: said } });
  await chats.begin({ sessionId: "one" });
  const first = chats.select("two");
  chats.select("one");
  chats.select("two");
  await first;
  assert.deepEqual(asked, [["open", "one"], ["open", "two"]]);
  assert.deepEqual([shown(chats).sessionId, shown(chats).phase], ["two", "ready"]);
});

test("a message meant for a new chat that couldn't open goes back into the box", async () => {
  const { chats, world } = setup({ saved: { one: said } });
  const back = [];
  await chats.begin({ sessionId: "one" });
  chats.use({ onUnsent: (items) => back.push(...items) });
  world.down = true;
  await chats.start({ items: [{ text: "Keep me", files: [] }] });
  assert.equal(shown(chats).phase, "failed");
  chats.select("one");
  assert.deepEqual(back.map((item) => item.text), ["Keep me"]);
});
