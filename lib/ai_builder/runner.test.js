import test from "node:test";
import assert from "node:assert/strict";

import { StepError, createRunner } from "./runner.js";

const start = { type: "start", step: "s", model: "Small" };
const text = (value) => ({ type: "text", text: value });
const done = (calls = [], extra = {}) => ({ type: "done", stop: calls.length ? "tool_use" : "end_turn", calls, charged: 1, credits: { left: 90 }, ...extra });
const call = (id, name, input = {}) => ({ id, name, input });
const change = (id, callId, title = "Tickets") => ({ id, callId, turn: "t", title, details: ["Standard: £25"], section: "tickets", undone: false });

// Each reply is a list of events, an error to throw, or a function of the request.
function setup(replies, { session = {}, tool, page, undo } = {}) {
  const sent = [];
  const opens = [];
  const tools = [];
  const rows = [];
  const api = {
    open: async (body) => {
      opens.push(body);
      const fresh = typeof session === "function" ? session(opens.length) : session;
      return { sessionId: "one", token: `token-${opens.length}`, expiresAt: new Date(Date.now() + 1800000).toISOString(), credits: { left: 100 }, model: { id: "small" }, models: [], messages: [], changes: [], ...fresh };
    },
    async *step({ session: current, body, signal }) {
      sent.push({ ...body, token: current.token });
      const reply = replies.shift();
      const events = typeof reply === "function" ? await reply({ body, signal }) : reply;
      if (events instanceof Error) throw events;
      for (const event of events) {
        if (event instanceof Error) throw event;
        yield event;
      }
    },
    tool: async (body) => {
      tools.push(body);
      return (await tool?.(body, tools.length)) ?? { content: "Saved.", isError: false, row: { id: "e", n: tools.length }, change: change(`c-${body.call.id}`, body.call.id) };
    },
    undo: async (body) => undo?.(body) ?? { row: { id: "e" }, undone: body.changeIds, skipped: [] },
    upload: async ({ file }) => ({ path: `one/${file.name}`, type: file.type }),
  };
  let id = 0;
  const runner = createRunner({ api, eventId: "e", page: page ?? { openScreen: () => ({ content: "Opened." }), showSection: () => ({ content: "Shown." }) }, onRow: (row) => rows.push(row), newId: () => `id-${(id += 1)}`, pause: async () => {} });
  return { runner, sent, opens, tools, rows };
}

const until = async (check) => {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((next) => setImmediate(next));
  assert.ok(check(), "never happened");
};
const idle = (runner) => until(() => !runner.getState().working && !runner.getState().queued.length);
const labels = (runner) => runner.getState().turns.at(-1).parts.map((part) => part.text ?? `${part.label} (${part.state})`);

test("runs the changes a reply asks for and sends back what happened", async () => {
  const { runner, sent, tools, rows } = setup([
    [start, text("Adding "), text("tickets."), { type: "tool_start", id: "a", name: "update_list" }, done([call("a", "update_list", { id: "event.tickets", add: [] })])],
    [start, text("Added 1 ticket type."), done()],
  ]);
  await runner.open();
  runner.send({ text: "Add a ticket" });
  await idle(runner);
  assert.deepEqual(sent.map(({ kind }) => kind), ["message", "results"]);
  assert.deepEqual(sent[1].results, [{ id: "a", content: "Saved.", is_error: false }]);
  assert.deepEqual(labels(runner), ["Adding tickets.", "Updated tickets (done)", "Added 1 ticket type."]);
  assert.equal(tools[0].turn, runner.getState().turns[0].id);
  assert.equal(rows.length, 1);
  assert.equal(runner.getState().turns[0].charged, 2);
  assert.equal(runner.getState().credits.left, 90);
});

test("a question waits for the person, and typing answers it", async () => {
  const question = call("q", "ask_options", { question: "How much is a ticket?", options: [{ label: "Free", recommended: true }, { label: "£10" }] });
  const { runner, sent } = setup([[start, done([question])], [start, text("Set to £12."), done()]]);
  await runner.open();
  runner.send({ text: "Add a ticket" });
  await until(() => runner.getState().question);
  assert.equal(runner.getState().question.options[0].recommended, true);
  runner.send({ text: "£12" });
  await idle(runner);
  assert.deepEqual(sent[1].results, [{ id: "q", content: "£12" }]);
  assert.equal(runner.getState().turns.length, 1);
  assert.equal(runner.getState().turns[0].parts[0].answer, "£12");
});

test("a question without options goes back to the model instead of the person", async () => {
  const { runner, sent } = setup([[start, done([call("q", "ask_options", { question: "Which?" })])], [start, done()]]);
  await runner.open();
  runner.send({ text: "Hi" });
  await idle(runner);
  assert.equal(sent[1].results[0].is_error, true);
});

test("words typed while it works go out with the next step", async () => {
  let runner;
  const world = setup([
    () => {
      runner.send({ text: "Make it £30" });
      return [start, done([call("a", "update_list")])];
    },
    [start, text("Done."), done()],
  ]);
  runner = world.runner;
  await runner.open();
  runner.send({ text: "Add a ticket" });
  await idle(runner);
  assert.equal(world.sent[1].kind, "message");
  assert.equal(world.sent[1].text, "Make it £30");
  assert.equal(world.sent[1].results[0].id, "a");
  assert.deepEqual(runner.getState().turns.map((turn) => turn.text), ["Add a ticket", "Make it £30"]);
});

test("stopping keeps finished changes and reports them with the next message", async () => {
  let runner;
  const world = setup([[start, done([call("a", "update_basics"), call("b", "update_list")])], [start, done()]], {
    tool: () => {
      runner.stop();
      return null;
    },
  });
  runner = world.runner;
  await runner.open();
  runner.send({ text: "Go" });
  await idle(runner);
  assert.equal(world.tools.length, 1);
  assert.deepEqual(runner.getState().turns[0].parts.map((part) => part.state), ["done"]);
  assert.equal(runner.getState().problem, null);
  runner.send({ text: "Now something else" });
  await idle(runner);
  assert.deepEqual(world.sent[1].results.map((result) => result.id), ["a"]);
});

test("a stopped question is closed, not answered", async () => {
  const { runner, sent } = setup([[start, done([call("q", "ask_options", { question: "Which?", options: [{ label: "A" }] })])]]);
  await runner.open();
  runner.send({ text: "Go" });
  await until(() => runner.getState().question);
  runner.stop();
  await idle(runner);
  assert.equal(runner.getState().question, null);
  assert.equal(runner.getState().turns[0].parts[0].state, "stopped");
  assert.equal(sent.length, 1);
});

test("no credits keeps the message ready to send again", async () => {
  const { runner, sent } = setup([new StepError("no_credits", "There aren't enough AI credits for the next step."), [start, text("Hello."), done()]]);
  await runner.open();
  runner.send({ text: "Go" });
  await until(() => runner.getState().problem);
  assert.equal(runner.getState().problem.code, "no_credits");
  runner.retry();
  await idle(runner);
  assert.deepEqual(sent.map((step) => step.text), ["Go", "Go"]);
  assert.equal(runner.getState().turns.length, 1);
  assert.equal(runner.getState().problem, null);
});

test("the pause at 25 credits sends the same results again once confirmed", async () => {
  const { runner, sent } = setup([[start, done([call("a", "update_list")])], new StepError("confirm_spend", "Keep going?", { spent: 26 }), [start, done()]]);
  await runner.open();
  runner.send({ text: "Go" });
  await until(() => runner.getState().problem);
  assert.equal(runner.getState().problem.spent, 26);
  runner.retry();
  await idle(runner);
  assert.equal(sent[2].confirm, true);
  assert.deepEqual(sent[2].results, sent[1].results);
});

test("an expired session is renewed once and the step sent again", async () => {
  const { runner, sent, opens } = setup([new StepError("session_expired", "Timed out."), [start, text("Hi."), done()]]);
  await runner.open();
  runner.send({ text: "Go" });
  await idle(runner);
  assert.equal(opens.length, 2);
  assert.deepEqual(sent.map((step) => step.token), ["token-1", "token-2"]);
  assert.deepEqual(labels(runner), ["Hi."]);
});

test("a failed reply continues without sending the message twice", async () => {
  const { runner, sent } = setup([[start, { type: "error", code: "unavailable", message: "AI isn't available right now." }], [start, text("Hi."), done()]]);
  await runner.open();
  runner.send({ text: "Go" });
  await until(() => runner.getState().problem);
  runner.retry();
  await idle(runner);
  assert.deepEqual(sent.map((step) => step.kind), ["message", "continue"]);
});

test("after a dropped connection the saved conversation decides what to send", async () => {
  const saved = [{ role: "user", content: [{ type: "text", text: "Go" }] }];
  const arrived = setup([new StepError("dropped", "The connection dropped.", { dropped: true }), [start, text("Hi."), done()]], { session: (n) => (n > 1 ? { messages: saved } : {}) });
  await arrived.runner.open();
  arrived.runner.send({ text: "Go" });
  await until(() => arrived.runner.getState().problem);
  arrived.runner.retry();
  await until(() => arrived.sent.length === 2);
  await idle(arrived.runner);
  assert.equal(arrived.sent[1].kind, "continue");

  const lost = setup([new StepError("offline", "Couldn't reach the server.", { dropped: true }), [start, text("Hi."), done()]]);
  await lost.runner.open();
  lost.runner.send({ text: "Go" });
  await until(() => lost.runner.getState().problem);
  lost.runner.retry();
  await until(() => lost.sent.length === 2);
  await idle(lost.runner);
  assert.deepEqual([lost.sent[1].kind, lost.sent[1].text, lost.runner.getState().turns.length], ["message", "Go", 1]);
});

test("a reply cut off mid-change is told so, and nothing runs", async () => {
  const { runner, sent, tools } = setup([[start, done([call("a", "update_list", { INVALID_JSON: "{" })], { stop: "max_tokens" })], [start, done()]]);
  await runner.open();
  runner.send({ text: "Go" });
  await idle(runner);
  assert.equal(tools.length, 0);
  assert.equal(sent[1].results[0].is_error, true);
});

test("a tool that fails once is asked again, and a second failure is reported", async () => {
  const { runner, sent, tools } = setup([[start, done([call("a", "update_list")])], [start, done()]], {
    tool: () => {
      throw new Error("Couldn't reach the server.");
    },
  });
  await runner.open();
  runner.send({ text: "Go" });
  await idle(runner);
  assert.equal(tools.length, 2);
  assert.match(sent[1].results[0].content, /didn't go through/);
  assert.equal(runner.getState().turns[0].parts[0].state, "failed");
});

test("files are read first and their text goes inside the message", async () => {
  const { runner, sent } = setup([[start, { type: "read", text: "Doors 7pm", complete: true, charged: 0.2, credits: { left: 80 } }], [start, text("Set the time."), done()]]);
  await runner.open();
  runner.send({ text: "Use this", files: [{ name: "poster.jpg", type: "image/jpeg", size: 10 }] });
  await idle(runner);
  assert.deepEqual(sent.map((step) => step.kind), ["read", "message"]);
  assert.match(sent[1].text, /Doors 7pm/);
  assert.deepEqual(runner.getState().turns[0].files, ["poster.jpg"]);
  assert.deepEqual(labels(runner), ["Read poster.jpg (done)", "Set the time."]);
});

test("a file that can't be read holds the message back, and trying again doesn't pay twice for the others", async () => {
  const readA = [start, { type: "read", text: "A", charged: 1 }];
  const { runner, sent } = setup([readA, [start, { type: "read", text: "", charged: 0 }], [start, { type: "read", text: "B", charged: 1 }], [start, done()]]);
  await runner.open();
  runner.send({ text: "Use these", files: [{ name: "a.png", type: "image/png" }, { name: "b.png", type: "image/png" }] });
  await until(() => runner.getState().problem);
  assert.match(runner.getState().problem.message, /b\.png/);
  runner.retry();
  await idle(runner);
  assert.deepEqual(sent.map((step) => step.file?.path ?? step.kind), ["one/a.png", "one/b.png", "one/b.png", "message"]);
});

test("undo marks the changes and tells the next message", async () => {
  const { runner, sent } = setup([[start, done([call("a", "update_list"), call("b", "update_basics")])], [start, done()], [start, done()]], {
    undo: (body) => ({ row: { id: "e" }, undone: [body.changeIds[1]], skipped: [{ id: body.changeIds[0], title: "Tickets", reason: "Changed since." }] }),
  });
  await runner.open();
  runner.send({ text: "Go" });
  await idle(runner);
  const outcome = await runner.undo(runner.getState().turns[0].id);
  assert.equal(outcome.skipped.length, 1);
  assert.deepEqual(runner.getState().turns[0].parts.map((part) => part.change.undone), [true, false]);
  runner.send({ text: "Next" });
  await idle(runner);
  assert.match(sent.at(-1).text, /<note>The organizer undid: Tickets\.<\/note>/);
});

test("an unfinished conversation picks up where it was, without repeating what was saved", async () => {
  const messages = [
    { role: "user", content: [{ type: "text", text: "Go" }] },
    { role: "assistant", content: [{ type: "text", text: "On it." }, { type: "tool_use", id: "a", name: "update_list", input: { id: "event.tickets" } }, { type: "tool_use", id: "b", name: "update_basics", input: { date: "2027-05-01" } }] },
  ];
  const { runner, sent, tools } = setup([[start, text("Done."), done()]], { session: { messages, changes: [change("c1", "a")] } });
  await runner.open();
  assert.equal(runner.getState().problem.code, "interrupted");
  assert.deepEqual(labels(runner), ["On it.", "Updated tickets (done)", "Setting the date (stopped)"]);
  runner.retry();
  await idle(runner);
  assert.deepEqual(tools.map((body) => body.call.id), ["b"]);
  assert.deepEqual(sent[0].results.map((result) => result.id), ["a", "b"]);
  assert.match(sent[0].results[0].content, /^Saved\. Tickets/);
  assert.deepEqual(labels(runner), ["On it.", "Updated tickets (done)", "Set the date (done)", "Done."]);
});
