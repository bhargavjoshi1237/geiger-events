import test from "node:test";
import assert from "node:assert/strict";

import { StepError, createRunner } from "./runner.js";

const start = { type: "start", step: "s", model: "Small" };
const text = (value) => ({ type: "text", text: value });
const done = (calls = [], extra = {}) => ({ type: "done", stop: calls.length ? "tool_use" : "end_turn", calls, charged: 1, credits: { left: 90 }, ...extra });
const call = (id, name, input = {}) => ({ id, name, input });
const change = (id, callId, title = "Tickets") => ({ id, callId, turn: "t", title, details: ["Standard: £25"], section: "tickets", undone: false });

// Each reply is a list of events, an error to throw, or a function of the request.
function setup(replies, { session = {}, tool, undo, attach, seeing, takePictures, clock = { at: 1 } } = {}) {
  const sent = [];
  const opens = [];
  const tools = [];
  const rows = [];
  const rated = [];
  const kept = [];
  const attached = [];
  const seen = { versions: 0 };
  const api = {
    version: async (body) => (kept.push(body), { id: "v", number: 4, skipped: [] }),
    manage: async (body) => {
      if (rated.fail) throw new Error("no");
      rated.push(body);
    },
    open: async (body) => {
      opens.push(body);
      const fresh = typeof session === "function" ? session(opens.length) : session;
      return { sessionId: "one", token: `token-${opens.length}`, expiresAt: new Date(Date.now() + 1800000).toISOString(), credits: { left: 100 }, model: { id: "small" }, models: [], efforts: [], messages: [], changes: [], ...fresh };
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
    attach: async ({ session: current, file, signal }) => {
      attached.push(file.name);
      await attach?.({ file, signal, tries: attached.length });
      return `${current.sessionId}/${attached.length}-${file.name}`;
    },
  };
  let id = 0;
  const runner = createRunner({ api, eventId: "e", hooks: { openScreen: () => ({ content: "Opened." }), showSection: () => ({ content: "Shown." }), onRow: (row) => rows.push(row), onVersion: () => (seen.versions += 1), lookAtPage: ({ section }) => ({ content: `Looked at ${section}.` }), takePictures, seeing: () => seeing?.() }, newId: () => `id-${(id += 1)}`, pause: async () => {}, now: () => clock.at });
  return { runner, sent, opens, tools, rows, rated, kept, attached, seen };
}

test("the thinking level goes with the next message, and a new chat starts at the one picked last", async () => {
  const levels = { efforts: ["low", "medium", "high", "xhigh"], effort: "medium" };
  const { runner, sent } = setup([[start, text("One."), done()], [start, text("Two."), done()], [start, text("Three."), done()]], { session: levels });
  const kept = [];
  runner.use({ usualEffort: () => "high", onEffort: (level) => kept.push(level) });
  await runner.open();
  assert.equal(runner.getState().effort, "high");
  runner.send({ text: "One" });
  await until(() => sent.length === 1 && !runner.getState().working);
  runner.setEffort("xhigh");
  runner.setEffort("max");
  await runner.refresh();
  assert.equal(runner.getState().effort, "xhigh");
  runner.send({ text: "Two" });
  await until(() => sent.length === 2 && !runner.getState().working);
  await runner.rerun();
  await until(() => sent.length === 3 && !runner.getState().working);
  assert.deepEqual(sent.map((step) => step.effort), ["high", "xhigh", "xhigh"]);
  assert.deepEqual(kept, ["xhigh"]);
});

test("a saved chat keeps its own thinking level, and a model without levels has none", async () => {
  const messages = [{ role: "user", position: 1, content: [{ type: "text", text: "Hi" }] }, { role: "assistant", position: 2, content: [{ type: "text", text: "Hello." }] }];
  const saved = setup([], { session: { efforts: ["low", "medium", "high", "xhigh"], effort: "low", messages } });
  saved.runner.use({ usualEffort: () => "high" });
  await saved.runner.open({ sessionId: "one" });
  assert.equal(saved.runner.getState().effort, "low");

  const plain = setup([[start, text("Hi."), done()]], { session: { efforts: [], effort: null } });
  plain.runner.use({ usualEffort: () => "high" });
  await plain.runner.open();
  assert.equal(plain.runner.getState().effort, null);
  plain.runner.send({ text: "Hi" });
  await until(() => plain.sent.length === 1);
  assert.equal("effort" in plain.sent[0], false);
});

test("a saved chat shows what each reply cost, and a copied one shows nothing", async () => {
  const said = (position, role, content, charged) => ({ position, role, content, ...(charged === undefined ? {} : { charged }) });
  const history = (costs) => [
    said(1, "user", [{ type: "text", text: "Hi" }], costs[0]), said(2, "assistant", [{ type: "tool_use", id: "c", name: "read_event", input: {} }], null),
    said(3, "user", [{ type: "tool_result", tool_use_id: "c", content: "{}" }], costs[1]), said(4, "assistant", [{ type: "text", text: "Done." }], null),
  ];
  for (const [costs, shown] of [[[0.5, 0.25], 0.75], [[null, null], null], [[], null]]) {
    const { runner } = setup([], { session: { messages: history(costs) } });
    await runner.open({ sessionId: "one" });
    assert.equal(runner.getState().turns[0].charged, shown);
  }
});

const until = async (check) => {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((next) => setImmediate(next));
  assert.ok(check(), "never happened");
};
const idle = (runner) => until(() => !runner.getState().working && !runner.getState().queued.length);
const labels = (runner) => runner.getState().turns.at(-1).parts.map((part) => part.text ?? `${part.label} (${part.state})`);

test("a message says when they are looking at the phone page, and only then", async () => {
  let phone = true;
  const { runner, sent } = setup([[start, text("Ok."), done()], [start, text("Ok."), done()]], { seeing: () => (phone ? "They are looking at the phone page in the preview." : undefined) });
  await runner.open();
  runner.send({ text: "Smaller title" });
  await idle(runner);
  phone = false;
  runner.send({ text: "And the colours" });
  await idle(runner);
  assert.equal(sent[0].text, "Smaller title\n\n<note>They are looking at the phone page in the preview.</note>");
  assert.equal(sent[1].text, "And the colours");
  assert.equal(runner.getState().turns[0].text, "Smaller title");
});

test("a version keeps the event as it was at one reply, or at the offer inside one", async () => {
  const { runner, kept, sent } = setup([
    [start, done([call("a", "update_basics", {}), call("offer", "offer_version", { name: "Old look", reason: "Before the new one." }), call("b", "update_design", {})])],
    [start, text("Done."), done()],
    [start, done([call("c", "update_list", {})])],
    [start, text("Added."), done()],
  ]);
  await runner.open();
  runner.send({ text: "New look" });
  await idle(runner);
  runner.send({ text: "Add a ticket" });
  await idle(runner);
  assert.match(sent[1].results[1].content, /one click/);
  const [first, second] = runner.getState().turns;
  await runner.keepVersion({ turnId: first.id, partId: "offer", name: "Old look" });
  await runner.keepVersion({ turnId: first.id });
  await runner.keepVersion({ turnId: second.id });
  assert.deepEqual(kept.map((body) => body.changeIds), [["c-b", "c-c"], ["c-c"], []]);
  assert.equal(kept[0].name, "Old look");
});

test("asked for a version, it makes the change, saves the version and shows its number, also when the chat is opened again", async () => {
  const save = call("v", "save_version", { name: "New layout" });
  const { runner, sent, tools, seen } = setup([[start, done([call("a", "update_design", { layout: "spotlight" }), save])], [start, text("Saved as Version 4."), done()]], { tool: (body) => (body.call.name === "save_version" ? { content: "Saved as Version 4.", isError: false, row: null, change: null } : undefined) });
  await runner.open();
  runner.send({ text: "Change the layout and make a new version of it" });
  await idle(runner);
  assert.equal(tools.filter((body) => body.call.name === "save_version").length, 1);
  assert.equal(seen.versions, 1);
  assert.equal(sent[1].results[1].content, "Saved as Version 4.");
  assert.equal(runner.getState().turns[0].parts.find((part) => part.id === "v").kept, 4);

  const messages = [
    { role: "user", position: 1, content: [{ type: "text", text: "Make a version" }] },
    { role: "assistant", position: 2, content: [{ type: "tool_use", ...save }] },
    { role: "user", position: 3, content: [{ type: "tool_result", tool_use_id: "v", content: "Saved as Version 4." }] },
    { role: "assistant", position: 4, content: [{ type: "text", text: "Done." }] },
  ];
  const again = setup([], { session: { messages } });
  await again.runner.open();
  assert.equal(again.runner.getState().turns[0].parts.find((part) => part.id === "v").kept, 4);
  assert.equal(again.kept.length, 0);
});

test("a version is never saved twice when the answer gets lost, and looking at the page stays in the page", async () => {
  const { runner, tools, sent } = setup([[start, done([call("l", "look_at_page", { section: "top" }), call("v", "save_version", { name: "New" })])], [start, text("Please check."), done()]], { tool: () => { throw new Error("lost"); } });
  await runner.open();
  runner.send({ text: "Keep this as a version" });
  await idle(runner);
  assert.deepEqual(tools.map((body) => body.call.name), ["save_version"]);
  assert.equal(sent[1].results[0].content, "Looked at top.");
  assert.match(sent[1].results[1].content, /Don't save it again/);
  assert.equal(sent[1].results[1].is_error, true);
});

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

const dropped = () => new StepError("dropped", "The connection dropped.");
const duplicate = () => new StepError("duplicate", "This step already ran.");
const said = (value) => ({ role: "user", content: [{ type: "text", text: value }] });

test("after a dropped connection the same step goes again, under the same id", async () => {
  const { runner, sent } = setup([dropped(), [start, text("Hi."), done()]]);
  await runner.open();
  runner.send({ text: "Yes" });
  await until(() => runner.getState().problem);
  runner.retry();
  await until(() => sent.length === 2);
  await idle(runner);
  assert.deepEqual([sent[1].kind, sent[1].text, runner.getState().turns.length], ["message", "Yes", 1]);
  assert.equal(sent[1].request_id, sent[0].request_id);
});

test("a step that had arrived isn't sent twice, even when it repeats an earlier message", async () => {
  const saved = [said("Yes"), { role: "assistant", content: [{ type: "text", text: "Done." }] }, said("Yes")];
  const { runner, sent } = setup([dropped(), duplicate(), [start, text("Hi."), done()]], { session: (n) => (n > 1 ? { messages: saved } : {}) });
  await runner.open();
  runner.send({ text: "Yes" });
  await until(() => runner.getState().problem);
  runner.retry();
  await until(() => sent.length === 3);
  await idle(runner);
  assert.equal(sent[2].kind, "continue");
  assert.deepEqual(runner.getState().turns.map((turn) => turn.text), ["Yes", "Yes"]);
});

const held = () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  return { gate, release: () => release() };
};
const kinds = (sent) => sent.map(({ kind, text: words }) => (kind === "message" ? words : kind));
const shown = (runner) => runner.getState().turns.map((turn) => `${turn.text}${turn.unsent ? " (not sent)" : ""}`);

test("closing the page ends the run and hands back what never went out", async () => {
  const { gate, release } = held();
  const { runner, sent, tools } = setup([[start, done([call("a", "update_list")])], [start, done([call("b", "update_list")])]], { tool: () => gate });
  await runner.open();
  runner.send({ text: "A" });
  await until(() => tools.length === 1);
  runner.send({ text: "B" });
  assert.deepEqual(runner.close().map((item) => item.text), ["B"]);
  release();
  await new Promise((next) => setTimeout(next, 5));
  assert.deepEqual([kinds(sent), tools.length, runner.getState().working], [["A"], 1, false]);
});

test("a queued message still goes out after the conversation is read again, and in order", async () => {
  const saved = [said("A"), { role: "assistant", content: [{ type: "text", text: "Done." }] }];
  const { gate, release } = held();
  const { runner, sent } = setup([async () => { await gate; return dropped(); }, duplicate(), [start, done()], [start, done()]], { session: (n) => (n > 1 ? { messages: saved } : {}) });
  await runner.open();
  runner.send({ text: "A" });
  await until(() => sent.length === 1);
  runner.send({ text: "B" });
  release();
  await until(() => runner.getState().problem);
  runner.retry();
  await until(() => sent.length === 3);
  await idle(runner);
  assert.deepEqual(kinds(sent), ["A", "A", "B"]);
  assert.deepEqual(shown(runner), ["A", "B"]);
});

test("a message that couldn't go out goes before the next one", async () => {
  const { runner, sent } = setup([new StepError("offline", "No connection."), [start, done()], [start, done()]]);
  await runner.open();
  runner.send({ text: "A" });
  await until(() => runner.getState().problem);
  assert.deepEqual(shown(runner), ["A (not sent)"]);
  runner.send({ text: "B" });
  await until(() => sent.length === 3);
  await idle(runner);
  assert.deepEqual(kinds(sent), ["A", "A", "B"]);
  assert.equal(sent[1].request_id, sent[0].request_id);
  assert.deepEqual(shown(runner), ["A", "B"]);
});

test("stopping before a message went out says so, and the next one doesn't bring it along", async () => {
  const { gate, release } = held();
  const { runner, sent, attached } = setup([[start, done()]], { attach: () => gate });
  await runner.open();
  runner.send({ text: "A", files: [{ name: "a.png", type: "image/png" }] });
  await until(() => attached.length === 1);
  runner.stop();
  release();
  await until(() => runner.getState().problem);
  assert.deepEqual([runner.getState().problem.code, shown(runner)], ["stopped", ["A (not sent)"]]);
  runner.send({ text: "B" });
  await until(() => sent.length === 1);
  await idle(runner);
  assert.deepEqual([kinds(sent), shown(runner)], [["B"], ["A (not sent)", "B"]]);
});

test("stopping at the credit pause still sends what was waiting", async () => {
  const pause = new StepError("confirm_spend", "Paused.", { spent: 25 });
  const { gate, release } = held();
  const { runner, sent } = setup([[start, done([call("a", "update_list")])], pause, [start, done()]], { tool: async () => { await gate; } });
  await runner.open();
  runner.send({ text: "A" });
  await until(() => runner.getState().turns.at(-1).parts.length);
  release();
  await until(() => runner.getState().problem);
  runner.dismiss();
  assert.deepEqual([sent.length, runner.getState().problem], [2, null]);
  runner.send({ text: "B" });
  await until(() => sent.length === 3);
  await idle(runner);
  assert.equal(sent[2].results.length, 1);
});

test("stop works while the conversation is being read again", async () => {
  const { gate, release } = held();
  const { runner, sent } = setup([dropped(), duplicate(), [start, done()]], { session: (n) => (n > 1 ? { then: (resolve) => gate.then(() => resolve({ messages: [said("Go")] })) } : {}) });
  await runner.open();
  runner.send({ text: "Go" });
  await until(() => runner.getState().problem);
  runner.retry();
  await until(() => sent.length === 2);
  runner.stop();
  release();
  await new Promise((next) => setTimeout(next, 5));
  assert.equal(sent.length, 2);
});

test("leaving while the conversation is being read again sends nothing more", async () => {
  let release;
  const { runner, sent, tools } = setup([dropped(), duplicate(), [start, done()]], {
    session: (n) => (n > 1 ? { then: (resolve) => { release = () => resolve({ messages: [said("Go")] }); } } : {}),
  });
  await runner.open();
  runner.send({ text: "Go" });
  await until(() => runner.getState().problem);
  runner.retry();
  await until(() => release || sent.length === 2);
  runner.close();
  release?.();
  await new Promise((next) => setTimeout(next, 5));
  assert.deepEqual([sent.length, tools.length], [2, 0]);
});

test("a full chat gives back the message it had no room for", async () => {
  const { runner } = setup([[start, text("Hi."), done()], new StepError("conversation_full", "Full.")]);
  await runner.open();
  runner.send({ text: "One" });
  await idle(runner);
  runner.send({ text: "Two", quote: "Hi." });
  await until(() => runner.getState().problem);
  assert.deepEqual(runner.takeUnsent().map((item) => [item.text, item.quote]), [["Two", "Hi."]]);
  assert.deepEqual([runner.getState().turns.map((turn) => turn.text), runner.getState().problem], [["One"], null]);
});

test("a chat that is summed up on the way says so, counts the cost and goes on", async () => {
  const context = (used) => ({ used, limit: 95000 });
  const { runner, sent } = setup([
    [start, text("Hi."), done([], { position: 2, context: context(94000) })],
    [{ type: "compacting" }, { type: "compacted", charged: 0.5, credits: { left: 80 }, context: context(4000) }, start, text("Done."), done([], { position: 4, context: context(5000) })],
  ]);
  await runner.open();
  runner.send({ text: "One" });
  await idle(runner);
  assert.deepEqual([runner.getState().context.used, runner.getState().turns[0].position], [94000, 2]);
  runner.send({ text: "Two" });
  await idle(runner);
  assert.equal(sent.length, 2);
  assert.deepEqual(labels(runner), ["Summed up older messages to make room (done)", "Done."]);
  assert.deepEqual([runner.getState().turns[1].charged, runner.getState().turns[1].position, runner.getState().context.used], [1.5, 4, 5000]);
});

test("a summary that fails leaves the message unsent, ready to go again under the same id", async () => {
  const { runner, sent } = setup([
    [{ type: "compacting" }, { type: "error", code: "unavailable", message: "Not now." }],
    [{ type: "compacting" }, { type: "compacted", charged: 1 }, start, text("Hi."), done()],
  ]);
  await runner.open();
  runner.send({ text: "One" });
  await until(() => runner.getState().problem);
  assert.equal(runner.getState().turns[0].unsent, true);
  runner.retry();
  await idle(runner);
  assert.deepEqual(sent.map(({ kind }) => kind), ["message", "message"]);
  assert.equal(sent[0].request_id, sent[1].request_id);
});

test("summing up on request sends nothing else", async () => {
  const { runner, sent } = setup([[start, text("Hi."), done()], [{ type: "compacting" }, { type: "compacted", charged: 1, context: { used: 900, limit: 95000 } }, { type: "done", stop: "end_turn", calls: [], charged: 0 }]]);
  await runner.open();
  runner.compact();
  assert.equal(sent.length, 0);
  runner.send({ text: "One" });
  await idle(runner);
  runner.compact();
  await idle(runner);
  assert.deepEqual([sent.map(({ kind }) => kind), runner.getState().context.used, runner.getState().problem], [["message", "compact"], 900, null]);
});

test("summing up leaves a message that is still waiting ready to go, and a failed summary can be asked for again", async () => {
  const down = new StepError("unavailable", "Not now.");
  const summed = [{ type: "compacting" }, { type: "compacted", charged: 1 }, { type: "done", stop: "end_turn", calls: [], charged: 0 }];
  const { runner, sent } = setup([[start, text("Hi."), done()], down, summed, [start, done()], down, summed]);
  await runner.open();
  runner.send({ text: "One" });
  await idle(runner);
  runner.send({ text: "Two" });
  await until(() => runner.getState().problem);
  runner.compact();
  await until(() => sent.length === 3 && runner.getState().problem);
  assert.equal(runner.getState().turns.at(-1).unsent, true);
  runner.retry();
  await idle(runner);
  assert.deepEqual([sent[3].kind, sent[3].request_id], ["message", sent[1].request_id]);
  runner.compact();
  await until(() => runner.getState().problem);
  runner.retry();
  await idle(runner);
  assert.deepEqual(sent.slice(4).map(({ kind }) => kind), ["compact", "compact"]);
  assert.notEqual(sent[4].request_id, sent[5].request_id);
});

test("a message that starts a new chat gives it its name", async () => {
  const { runner, sent } = setup([[start, done()], new StepError("conversation_full", "Full."), [start, done()]]);
  await runner.open();
  runner.send({ text: "One" });
  await idle(runner);
  runner.send({ text: "See https://example.com/gala" });
  await until(() => runner.getState().problem);
  await runner.open({ resume: false, items: runner.takeUnsent() });
  await idle(runner);
  assert.deepEqual(sent.slice(1).map(({ title }) => title), ["One", "See https://example.com/gala"]);
  assert.notEqual(sent[1].request_id, sent[2].request_id);
});

test("a new chat is named after its first message, and quoted words travel with it", async () => {
  const { runner, sent } = setup([[start, done()], [start, done()]]);
  await runner.open();
  runner.send({ text: "Add a ticket" });
  await idle(runner);
  runner.send({ text: "Cheaper", quote: "Standard is £25." });
  await idle(runner);
  assert.deepEqual(sent.map(({ title }) => title), ["Add a ticket", "Add a ticket"]);
  assert.equal(sent[1].text, "<quote>\nStandard is £25.\n</quote>\n\nCheaper");
  assert.equal(runner.getState().turns[1].quote, "Standard is £25.");
});

test("renewing opens the same chat again, never the latest one", async () => {
  const { runner, opens } = setup([new StepError("session_expired", "Old."), [start, done()]]);
  await runner.open({ sessionId: "one" });
  runner.send({ text: "One" });
  await idle(runner);
  assert.deepEqual(opens.map(({ sessionId }) => sessionId), ["one", "one"]);
});

test("an older chat is told when the event moved on, and shows ratings and where it was summed up", async () => {
  const said = (position, role, value, rating = null) => ({ position, role, rating, content: [{ type: "text", text: value }] });
  const messages = [said(1, "user", "One"), said(2, "assistant", "First.", -1), said(3, "user", "Two"), said(4, "assistant", "Second.")];
  const { runner, sent } = setup([[start, done()]], { session: { messages, eventChanged: true, summaries: [1], title: "Gala" } });
  await runner.open({ sessionId: "one" });
  const { turns, title } = runner.getState();
  assert.deepEqual(turns.map(({ position, rating }) => [position, rating]), [[2, -1], [4, null]]);
  assert.deepEqual([title, turns[0].parts.length, labels(runner)], ["Gala", 1, ["Summed up older messages to make room (done)", "Second."]]);
  runner.send({ text: "Go on" });
  await idle(runner);
  assert.match(sent[0].text, /<note>The event may have changed since this chat was last used\.<\/note>/);
});

test("a rating shows at once and goes back when it can't be saved", async () => {
  const { runner, rated } = setup([[start, text("Hi."), done([], { position: 2 })]]);
  await runner.open();
  runner.send({ text: "One" });
  await idle(runner);
  const [turn] = runner.getState().turns;
  await runner.rate(turn.id, 1);
  assert.deepEqual([rated.at(-1), runner.getState().turns[0].rating], [{ eventId: "e", sessionId: "one", action: "rate", position: 2, rating: 1 }, 1]);
  rated.fail = true;
  const failed = runner.rate(turn.id, null);
  assert.equal(runner.getState().turns[0].rating, null);
  await assert.rejects(failed);
  assert.equal(runner.getState().turns[0].rating, 1);
});

test("a message can go without a file that can't be opened", async () => {
  const attach = ({ file }) => {
    if (file.name === "b.pdf") throw new StepError("bad_file", "That file can't be opened.");
  };
  const { runner, sent } = setup([[start, done()]], { attach });
  await runner.open();
  runner.send({ text: "Use these", files: [{ name: "a.png", type: "image/png" }, { name: "b.pdf", type: "application/pdf" }] });
  await until(() => runner.getState().problem);
  assert.equal(runner.getState().problem.canSkipFile, true);
  assert.deepEqual(labels(runner), ["Couldn't add b.pdf (failed)"]);
  runner.sendWithoutFile();
  await until(() => sent.length === 1);
  await idle(runner);
  assert.deepEqual([sent[0].text, sent[0].files], ["Use these", ["one/1-a.png"]]);

  const only = setup([], { attach });
  await only.runner.open();
  only.runner.send({ files: [{ name: "b.pdf", type: "application/pdf" }] });
  await until(() => only.runner.getState().problem);
  assert.equal(only.runner.getState().problem.canSkipFile, false);
});

test("a question answered with a file closes, and the file comes with the next message", async () => {
  const question = call("q", "ask_options", { question: "Which date?", options: [{ label: "June" }, { label: "July" }] });
  const { runner, sent } = setup([[start, done([question])], [start, done()]]);
  await runner.open();
  runner.send({ text: "Go" });
  await until(() => runner.getState().question);
  assert.equal(runner.send({ files: [{ name: "a.png", type: "image/png" }] }), true);
  await until(() => sent.length === 2);
  await idle(runner);
  assert.deepEqual([sent[1].text, sent[1].files], ["Use what I attached.", ["one/1-a.png"]]);
  assert.match(sent[1].results[0].content, /answered with a file/);
});

test("only links the person gave are opened", async () => {
  const look = (id, url) => call(id, "read_link", { url });
  const { runner, sent, tools } = setup([[start, done([look("a", "https://www.example.com/gala"), look("b", "https://example.com/gala?note=secret")])], [start, done()]]);
  await runner.open();
  runner.send({ text: "Copy https://example.com/gala/, please" });
  await idle(runner);
  assert.deepEqual(tools.map((body) => body.call.id), ["a"]);
  assert.match(sent[1].results[1].content, /Only a link the person gave you/);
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

test("files go up first, and the message carries them as they are", async () => {
  const { runner, sent } = setup([[start, text("Set the time."), done()]]);
  await runner.open();
  runner.send({ text: "Use this", files: [{ name: "poster.jpg", type: "image/jpeg", size: 10 }] });
  await idle(runner);
  assert.deepEqual(sent.map(({ kind, text: words, files }) => [kind, words, files]), [["message", "Use this", ["one/1-poster.jpg"]]]);
  assert.deepEqual(runner.getState().turns[0].files, ["poster.jpg"]);
  assert.deepEqual(labels(runner), ["Set the time."]);
});

test("a file that can't go up holds the message back, and trying again doesn't send the others twice", async () => {
  const { runner, sent, attached } = setup([[start, done()]], { attach: ({ tries }) => {
    if (tries === 2) throw new StepError("offline", "The upload didn't go through.");
  } });
  await runner.open();
  runner.send({ text: "Use these", files: [{ name: "a.png", type: "image/png" }, { name: "b.png", type: "image/png" }] });
  await until(() => runner.getState().problem);
  assert.match(runner.getState().problem.message, /b\.png/);
  runner.retry();
  await idle(runner);
  assert.deepEqual([attached, sent.map((step) => step.files)], [["a.png", "b.png", "b.png"], [["one/1-a.png", "one/3-b.png"]]]);
});

test("a chat that timed out while a file went up opens again and goes on", async () => {
  const { runner, sent, opens, attached } = setup([[start, done()]], { attach: ({ tries }) => {
    if (tries === 1) throw new StepError("session_expired", "This chat timed out.");
  } });
  await runner.open();
  runner.send({ text: "Use this", files: [{ name: "a.png", type: "image/png" }] });
  await idle(runner);
  assert.deepEqual([opens.length, attached.length, sent[0].files], [2, 2, ["one/2-a.png"]]);
});

test("files that are gone are handed over again, and files that are too long together are given up on", async () => {
  const files = [{ name: "a.png", type: "image/png" }];
  const gone = setup([new StepError("file_gone", "One of the files isn't there any more."), [start, done()]], { seeing: () => "They are looking at the phone page." });
  await gone.runner.open();
  gone.runner.send({ text: "Use this", files });
  await until(() => gone.runner.getState().problem);
  gone.runner.retry();
  await idle(gone.runner);
  assert.deepEqual(gone.sent.map((step) => step.files), [["one/1-a.png"], ["one/2-a.png"]]);
  assert.equal(gone.sent[1].text, gone.sent[0].text);

  const long = setup([new StepError("files_too_long", "Those files are too long to send together."), [start, done()]]);
  await long.runner.open();
  long.runner.send({ text: "Use this", files });
  await until(() => long.runner.getState().problem);
  assert.equal(long.runner.getState().problem.canRetry, false);
  long.runner.send({ text: "Just the words" });
  await until(() => long.sent.length === 2);
  await idle(long.runner);
  assert.deepEqual([long.sent[1].text, long.sent[1].files], ["Just the words", undefined]);
});

test("the last message runs again after its changes are taken back, files and quote included", async () => {
  const undone = [];
  const { runner, sent, attached } = setup([
    [start, done([call("a", "update_list")])],
    [start, text("Added."), done()],
    [start, text("Added again."), done()],
  ], { undo: (body) => {
    undone.push(...body.changeIds);
    return { row: { id: "e" }, undone: body.changeIds, skipped: [] };
  } });
  await runner.open();
  assert.equal(await runner.rerun(), null);
  runner.send({ text: "Add this ticket", quote: "Standard: £25", files: [{ name: "poster.jpg" }] });
  await idle(runner);
  const first = sent.find((step) => step.kind === "message");
  runner.note("The organizer edited Tickets by hand.");
  await runner.rerun();
  await idle(runner);
  const again = sent.at(-1);
  assert.deepEqual(undone, ["c-a"]);
  assert.notEqual(again.request_id, first.request_id);
  assert.ok(again.text.startsWith(first.text));
  assert.deepEqual([again.files, attached.length], [["one/1-poster.jpg"], 1]);
  assert.match(again.text, /<note>The organizer edited Tickets by hand\. The organizer undid: Tickets\.<\/note>$/);
  const { turns } = runner.getState();
  assert.equal(turns.length, 2);
  assert.deepEqual([turns[1].text, turns[1].quote, turns[1].files], ["Add this ticket", "Standard: £25", ["poster.jpg"]]);
  assert.equal(turns[0].parts.find((part) => part.change).change.undone, true);
});

test("a saved chat shows the files of each message, and runs the last one again with them", async () => {
  const file = { type: "file", path: "older/a.png", name: "a.png", kind: "image" };
  const messages = [
    { role: "user", position: 1, content: [file, { type: "text", text: "Use what I attached." }] },
    { role: "assistant", position: 2, content: [{ type: "text", text: "Done." }] },
  ];
  const { runner, sent, attached } = setup([[start, text("Done again."), done()]], { session: { messages } });
  await runner.open();
  assert.deepEqual(runner.getState().turns[0].files, ["a.png"]);
  await runner.rerun();
  await idle(runner);
  assert.deepEqual([sent[0].files, attached, runner.getState().turns[1].files], [["older/a.png"], [], ["a.png"]]);
});

test("a message from a saved chat can run again, and never while something is going on or when taking back fails", async () => {
  const messages = [{ role: "user", position: 1, content: [{ type: "text", text: "Hi\n\n<note>Old news.</note>" }] }, { role: "assistant", position: 2, content: [{ type: "text", text: "Hello." }] }];
  const { runner, sent } = setup([[start, text("Hello again."), done()]], { session: { messages } });
  await runner.open();
  const running = runner.rerun();
  assert.equal(await runner.rerun(), null);
  await running;
  await idle(runner);
  assert.deepEqual(sent.map((step) => step.text), ["Hi"]);

  const failing = setup([[start, done([call("a", "update_list")])], [start, text("Added."), done()]], { undo: () => {
    throw new Error("The event changed.");
  } });
  await failing.runner.open();
  failing.runner.send({ text: "Add a ticket" });
  await idle(failing.runner);
  await assert.rejects(failing.runner.rerun(), /The event changed/);
  assert.equal(failing.sent.length, 2);
  assert.equal(failing.runner.getState().working, false);
});

test("one change can be undone and leaves the others", async () => {
  const asked = [];
  const { runner, sent } = setup([[start, done([call("a", "update_list"), call("b", "update_list")])], [start, text("Added."), done()], [start, text("Ok."), done()]], { undo: (body) => {
    asked.push(body.changeIds);
    return { row: { id: "e" }, undone: body.changeIds, skipped: [] };
  } });
  await runner.open();
  runner.send({ text: "Add two tickets" });
  await idle(runner);
  const [turn] = runner.getState().turns;
  await runner.undo(turn.id, "c-a");
  assert.equal(await runner.undo(turn.id, "c-a"), null);
  assert.deepEqual(asked, [["c-a"]]);
  assert.deepEqual(runner.getState().turns[0].parts.filter((part) => part.change).map((part) => part.change.undone), [true, false]);
  runner.send({ text: "Thanks" });
  await idle(runner);
  assert.match(sent.at(-1).text, /The organizer undid: Tickets\./);
});

test("steps know when they began and ended, and what a look at the colours found", async () => {
  const clock = { at: 1000 };
  const colours = "Main colours of the cover picture: #020102 (black, 84%), #592838 (dark plum, 5%), #0a0a0a (black, 2%).\nDark page colours that suit it: #1f1419 (very dark plum).";
  const { runner } = setup([
    [start, done([call("a", "read_colours")])],
    [start, done([call("b", "read_link", {})])],
    [start, text("Done."), done()],
  ], { clock, tool: (body) => {
    clock.at += 4000;
    return body.call.id === "a" ? { content: colours, isError: false } : null;
  } });
  await runner.open();
  runner.send({ text: "Match my cover" });
  await idle(runner);
  const [first, second, last] = runner.getState().turns[0].parts;
  assert.deepEqual([first.from, first.to, first.message], [1000, 5000, "Black, dark plum"]);
  assert.deepEqual([second.to, second.message], [5000, undefined]);
  assert.equal(last.type, "text");
  assert.equal(runner.getState().turns[0].askedAt, 5000);
});

test("a colour beside a choice is kept only when it is one", async () => {
  const question = call("q", "ask_options", { question: "Which background?", options: [{ label: "Deep maroon", colour: "#2a1215" }, { label: "Red", colour: "red;}" }] });
  const { runner } = setup([[start, done([question])]]);
  await runner.open();
  runner.send({ text: "Hi" });
  await until(() => runner.getState().question);
  assert.deepEqual(runner.getState().question.options.map((option) => option.colour), ["#2a1215", ""]);
  runner.stop();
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

const pictures = ({ sections }) => ({ content: `Pictures: ${sections.join(", ")}.`, pictures: sections.map((name) => ({ name })) });

test("pictures of the page go up and come back with their call, at most five for each message", async () => {
  const shoot = (id, sections) => call(id, "take_pictures", { sections });
  const { runner, sent, attached } = setup([
    [start, done([shoot("a", ["top", "tickets", "top"])])],
    [start, done([shoot("b", ["faq", "guests", "about", "location"])])],
    [start, done([shoot("c", ["top"])])],
    [start, text("Looks good."), done()],
    [start, done([shoot("d", ["top"])])],
    [start, text("Still good."), done()],
  ], { takePictures: pictures });
  await runner.open();
  runner.send({ text: "Does it look right?" });
  await idle(runner);
  const [first, second, third] = sent.slice(1).map((body) => body.results[0]);
  assert.deepEqual({ ...first, files: first.files.map((path) => path.split("-")[1]) }, { id: "a", content: "Pictures: top, tickets. You can take 3 more for this message.", files: ["top", "tickets"] });
  assert.equal(second.files.length, 3);
  assert.match(second.content, /No picture of location: 5 is the most for one message\. You can take 0 more/);
  assert.equal(third.is_error, true);
  assert.equal(third.files, undefined);
  runner.send({ text: "And now?" });
  await idle(runner);
  assert.equal(sent.at(-1).results[0].files.length, 1);
  assert.equal(attached.length, 6);
});

test("a chat service that can't show pictures yet gets none, and the assistant goes by the page's lines", async () => {
  const { runner, sent, attached } = setup([[start, done([call("a", "take_pictures", { sections: ["top"] })])], [start, text("Ok."), done()]], { session: { efforts: undefined }, takePictures: pictures });
  await runner.open();
  runner.send({ text: "Look" });
  await idle(runner);
  assert.match(sent[1].results[0].content, /look_at_page/);
  assert.deepEqual([sent[1].results[0].files, attached.length], [undefined, 0]);
});

test("a page out of view gives words instead of pictures, and Stop doesn't wait for one", async () => {
  const away = setup([[start, done([call("a", "take_pictures", { sections: ["top"] })])], [start, text("Ok."), done()]], { takePictures: () => ({ content: "The page isn't on their screen." }) });
  await away.runner.open();
  away.runner.send({ text: "Look" });
  await idle(away.runner);
  assert.deepEqual(away.sent[1].results, [{ id: "a", content: "The page isn't on their screen." }]);

  let asked = false;
  const slow = setup([[start, done([call("a", "take_pictures", { sections: ["top"] })])]], { takePictures: () => { asked = true; return new Promise(() => {}); } });
  await slow.runner.open();
  slow.runner.send({ text: "Look" });
  await until(() => asked);
  slow.runner.stop();
  await idle(slow.runner);
  assert.equal(slow.attached.length, 0);
});

test("reads next to each other run together, changes wait their turn, and results keep their order", async () => {
  const log = [];
  const tool = async ({ call: { id } }) => {
    log.push(`${id} starts`);
    for (let i = 0; i < (id === "a" ? 4 : 1); i += 1) await new Promise((next) => setImmediate(next));
    log.push(`${id} ends`);
    return { content: id, isError: false, row: null, change: null };
  };
  const { runner, sent } = setup([
    [start, done([call("a", "read_event"), call("b", "find_settings", { search: "faq" }), call("c", "update_design"), call("d", "read_event")])],
    [start, text("Done."), done()],
  ], { tool });
  await runner.open();
  runner.send({ text: "Go" });
  await idle(runner);
  assert.deepEqual(log, ["a starts", "b starts", "b ends", "a ends", "c starts", "c ends", "d starts", "d ends"]);
  assert.deepEqual(sent[1].results.map((result) => result.id), ["a", "b", "c", "d"]);
});

test("a new chat counts as empty: what the assistant always carries isn't part of it", async () => {
  const { runner } = setup([[start, text("Hi."), done([], { context: { used: 9000, limit: 95000 } })]], { session: { startSize: 8000, context: { used: 7900, limit: 95000 } } });
  await runner.open();
  assert.deepEqual(runner.getState().context, { used: 0, limit: 87000 });
  runner.send({ text: "Hello" });
  await idle(runner);
  assert.deepEqual(runner.getState().context, { used: 1000, limit: 87000 });
});

test("a saved chat shows the pictures the assistant took as its step, not as files the person sent", async () => {
  const messages = [
    { role: "user", position: 1, content: [{ type: "file", path: "one/poster", name: "poster.png", kind: "image" }, { type: "text", text: "Check the tickets" }] },
    { role: "assistant", position: 2, content: [{ type: "tool_use", id: "p", name: "take_pictures", input: { sections: ["tickets"] } }] },
    { role: "user", position: 3, content: [{ type: "tool_result", tool_use_id: "p", content: "One picture." }, { type: "file", tool_use_id: "p", path: "one/shot", name: "tickets, phone page.jpg", kind: "image" }] },
    { role: "assistant", position: 4, content: [{ type: "text", text: "Fine." }] },
  ];
  const { runner } = setup([], { session: { messages } });
  await runner.open();
  const { turns } = runner.getState();
  assert.equal(turns.length, 1);
  assert.deepEqual(turns[0].files, ["poster.png"]);
  assert.equal(turns[0].parts[0].label, "Took a picture of Tickets");
});

const standard = (picture) => ({ id: "p1", label: "Tickets · Standard", about: "A button.", picture: Promise.resolve(picture) });

test("a selected part goes with its message, picture first uploaded, and shows as itself and not as a file", async () => {
  const { runner, sent, attached } = setup([[start, text("Done."), done()], [start, text("Again."), done()]]);
  await runner.open();
  assert.equal(runner.send({ picks: [standard({ name: "Tickets · Standard.jpg" })] }), false);
  runner.send({ text: "Make this bigger", files: [{ name: "poster.png" }], picks: [standard({ name: "Tickets · Standard.jpg" })] });
  await idle(runner);
  assert.equal(attached.length, 2);
  assert.equal(sent[0].files.length, 2);
  assert.match(sent[0].text, /^<selected name="Tickets · Standard" picture="Tickets · Standard\.jpg">\nA button\.\n<\/selected>\n\nMake this bigger/);
  const shown = () => runner.getState().turns.at(-1);
  assert.deepEqual([shown().text, shown().picks, shown().files], ["Make this bigger", ["Tickets · Standard"], ["poster.png"]]);
  await runner.rerun();
  await idle(runner);
  assert.deepEqual([shown().text, shown().picks, shown().files], ["Make this bigger", ["Tickets · Standard"], ["poster.png"]]);
  assert.deepEqual(sent[1].files, sent[0].files);
});

test("a part whose picture never came still goes with its words", async () => {
  const { runner, sent, attached } = setup([[start, text("Done."), done()]]);
  await runner.open();
  runner.send({ text: "Make this bigger", picks: [standard(null)] });
  await idle(runner);
  assert.equal(attached.length, 0);
  assert.equal(sent[0].files, undefined);
  assert.match(sent[0].text, /^<selected name="Tickets · Standard">\nA button\./);
});

test("an attached picture goes on the page from the event's own files", async () => {
  const placed = (id, input) => [start, done([call(id, "place_picture", input)])];
  const { runner, tools, sent } = setup(
    [placed("p1", { file: "image.png", place: "cover" }), [start, done()], placed("p2", { file: "image 2.png", place: "gallery" }), [start, done()], placed("p3", { file: "old.png", place: "logo" }), [start, done()]],
    { tool: (body) => (body.call.id === "p2" ? { content: "Refused.", isError: true, row: null, change: null } : undefined) },
  );
  const stored = [];
  const dropped = [];
  runner.use({ storePicture: async (file, place) => `https://files.example/${stored.push([file.name, place])}.png`, dropPicture: (link) => dropped.push(link) });
  await runner.open();
  const picture = () => new File(["x"], "image.png", { type: "image/png" });
  runner.send({ text: "Use this as the cover", files: [picture()] });
  await until(() => sent.length === 2 && !runner.getState().working);
  assert.deepEqual(stored, [["image.png", "cover"]]);
  assert.deepEqual(tools[0].call.input, { file: "image.png", place: "cover", link: "https://files.example/1.png" });

  // A second one with the same name is another picture, and one the server wouldn't take isn't left in the files.
  runner.send({ text: "And this in the gallery", files: [picture()] });
  await until(() => sent.length === 4 && !runner.getState().working);
  assert.deepEqual(stored[1], ["image 2.png", "gallery"]);
  assert.deepEqual(dropped, ["https://files.example/2.png"]);

  runner.send({ text: "And the old one as the logo" });
  await until(() => sent.length === 6 && !runner.getState().working);
  assert.equal(stored.length, 2);
  assert.match(sent[5].results[0].content, /no picture called "old\.png".*There is: image\.png, image 2\.png\..*attach it again/);
});

test("a picture that can't be stored, or that nobody gave, changes nothing", async () => {
  const { runner, tools, sent } = setup([
    [start, done([call("p1", "place_picture", { file: "a.png", place: "cover" }), call("p2", "place_picture", { link: "https://evil.example/x.png", place: "cover" }), call("p3", "place_picture", { link: "https://mill.example/a.png", place: "cover" })])],
    [start, done()],
  ]);
  runner.use({ storePicture: async () => null });
  await runner.open();
  runner.send({ text: "Use this, or https://mill.example/a.png", files: [new File(["x"], "a.png", { type: "image/png" })] });
  await until(() => sent.length === 2 && !runner.getState().working);
  const [first, second, third] = sent[1].results;
  assert.match(first.content, /person who made this event/);
  assert.match(second.content, /attached or gave the address/);
  assert.deepEqual([first.is_error, second.is_error, third.is_error], [true, true, false]);
  assert.deepEqual(tools.map((body) => body.call.id), ["p3"]);
});
