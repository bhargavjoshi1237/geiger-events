import { givenLink } from "./links.js";
import { composeMessage } from "./message.js";
import { endLabel } from "./steps.js";
import { addCharge, addText, answerText, endCalls, markUndone, newTurn, openChanges, readHistory, readQuestion, readyCall, setCall, startCall } from "./turns.js";

// Runs a conversation from the browser: send a step, run the changes the reply asks for, send back what happened, until a reply asks for nothing.

const SKIPPED = "They skipped this question.";
const CUT_SHORT = "The reply was cut off before this was complete, so nothing changed. Send it again in smaller pieces.";
const RENEW_BEFORE_MS = 3 * 60 * 1000;
const BUSY_TRIES = 8;

// `accepted`: the message is saved, only the reply is missing. `cut`: the reply ended early. `without`: sends the message without the file that failed.
export class StepError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

const wordsIn = (messages = []) => messages.filter((message) => message.role === "user")
  .flatMap((message) => (Array.isArray(message.content) ? message.content : []).filter((block) => block.type === "text").map((block) => block.text));

// `hooks` are the page's own parts: openScreen, showSection, and onRow, which also gets what `mark` said when the change was asked for. `use` swaps them for newer ones.
export function createRunner({ api, eventId, hooks = {}, newId = () => crypto.randomUUID(), pause = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  const listeners = new Set();
  let state = { phase: "opening", turns: [], working: false, question: null, problem: null, queued: [], credits: null, model: null, models: [] };
  let session = null;
  let stopper = new AbortController();
  let settleQuestion = null;
  // The step last sent, what "Try Again" and "Send Without It" do, results not delivered yet, and facts for the next message.
  let held = null;
  let again = null;
  let without = null;
  // The message being sent, until the server has it, and every word the person has given so far.
  let sending = null;
  let given = [];
  let unsent = null;
  let notes = [];
  let opened = 0;

  const set = (patch) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  const editTurn = (fn) => set({ turns: state.turns.map((turn, i) => (i === state.turns.length - 1 ? fn(turn) : turn)) });
  const stopped = () => stopper.signal.aborted;

  function block(error, retry) {
    if (sending) editTurn((turn) => ({ ...turn, unsent: turn.id === sending.id }));
    again = retry;
    without = error.details?.without || null;
    set({ working: false, problem: { code: error.code || "unavailable", message: error.message, spent: error.details?.spent, canRetry: Boolean(retry), canSkipFile: Boolean(without) } });
  }

  // `quiet` keeps what is on screen; otherwise the saved conversation replaces it.
  async function connect({ resume = true, modelId, quiet = false } = {}) {
    const mine = opened;
    const previous = session?.sessionId;
    const next = await api.open({ eventId, resume, modelId });
    // The page closed or opened another conversation while this one was on its way.
    if (mine !== opened) throw new StepError("closed", "");
    session = next;
    set({ credits: session.credits, model: session.model, models: session.models || [], organizationId: session.organizationId });
    if (quiet && previous === session.sessionId) return null;
    given = wordsIn(session.messages);
    const { turns, pending, saved } = readHistory(session.messages, session.changes, newId);
    const known = new Set(saved.map((result) => result.id));
    unsent = [...saved, ...(unsent || []).filter((result) => !known.has(result.id))];
    set({ turns });
    return pending;
  }

  async function open(options) {
    const mine = (opened += 1);
    stopper.abort();
    stopper = new AbortController();
    settleQuestion?.(null);
    unsent = null;
    sending = null;
    notes = [];
    set({ phase: "opening", turns: [], problem: null, question: null, queued: [], working: false });
    try {
      const pending = await connect(options);
      if (mine !== opened) return;
      set({ phase: "ready" });
      if (pending) block(new StepError("interrupted", "The last reply didn't finish."), () => pickUp(pending));
    } catch (error) {
      if (mine !== opened) return;
      set({ phase: "failed" });
      block(error, () => open(options));
    }
  }

  async function listen(body) {
    let end = null;
    for await (const event of api.step({ session, body, signal: stopper.signal })) {
      if (event.type === "start" && body.kind !== "read") {
        unsent = null;
        if (body.kind === "message") sending = null;
      } else if (event.type === "text") editTurn((turn) => addText(turn, event.text));
      else if (event.type === "tool_start") editTurn((turn) => startCall(turn, event));
      else if (event.type === "error") throw new StepError(event.code, event.message, { accepted: true });
      else if (event.type === "done" || event.type === "read") end = event;
    }
    if (!end) throw new StepError("dropped", "The connection dropped.");
    if (body.kind === "message") sending = null;
    set({ credits: end.credits ?? state.credits });
    editTurn((turn) => addCharge(turn, end.charged));
    return end;
  }

  async function take(step) {
    if (Date.parse(session.expiresAt) - Date.now() < RENEW_BEFORE_MS) await connect({ quiet: true });
    let renewed = false;
    for (let tries = 0; ; tries += 1) {
      try {
        return await listen(step);
      } catch (error) {
        if (stopped()) return { stop: "stopped", calls: [] };
        error.waited = tries > 0;
        if (!renewed && (error.code === "session_expired" || error.code === "session_invalid")) {
          renewed = true;
          await connect({ quiet: true });
        } else if (error.code === "busy" && tries < BUSY_TRIES) await pause(1500);
        else throw error;
      }
    }
  }

  async function ask(call) {
    const question = readQuestion(call.input);
    if (!question) return { content: "The question needs text and at least one option with a label.", is_error: true };
    editTurn((turn) => setCall(turn, call.id, { state: "waiting" }));
    const answer = await new Promise((resolve) => {
      settleQuestion = resolve;
      set({ question: { id: call.id, ...question } });
    });
    settleQuestion = null;
    set({ question: null });
    if (answer === null) return null;
    editTurn((turn) => setCall(turn, call.id, { answer: answerText(answer) }));
    return { content: answer };
  }

  // These happen on the page itself; everything else runs on the server.
  const onPage = {
    ask_options: ask,
    open_screen: async (call) => hooks.openScreen(call.input?.section),
    show_section: async (call) => hooks.showSection(call.input?.section),
    offer_publish: async () => ({ content: "They can see the checklist and the publish button now. Publishing is theirs to do." }),
  };

  async function onServer(call) {
    if (call.name === "read_link" && !givenLink(call.input?.url, [...given, ...state.turns.flatMap((turn) => turn.parts.map((part) => part.answer || ""))])) {
      return { content: "Only a link the person gave you can be opened. Ask them to paste this one if it's needed.", is_error: true };
    }
    const body = { eventId, sessionId: session.sessionId, turn: state.turns.at(-1).id, call };
    const mark = hooks.mark?.();
    // Asking twice is safe: the server answers a repeated call without doing it again.
    const outcome = await api.tool(body).catch(() => api.tool(body));
    if (outcome.row) hooks.onRow?.(outcome.row, mark);
    return { content: outcome.content, is_error: outcome.isError === true, change: outcome.change || undefined };
  }

  // Results come back in order; a stop leaves the rest out, and the server reports those as not run.
  async function runCalls(calls) {
    const done = new Map((unsent || []).map((result) => [result.id, result]));
    const results = [];
    for (const call of calls) {
      if (done.has(call.id)) {
        results.push(done.get(call.id));
        continue;
      }
      if (stopped()) break;
      editTurn((turn) => readyCall(turn, call));
      const result = await Promise.resolve((onPage[call.name] ?? onServer)(call)).catch((error) => ({ content: `This didn't go through: ${error.message}`, is_error: true }));
      if (!result) break;
      const { change, ...sent } = result;
      results.push({ id: call.id, ...sent });
      editTurn((turn) => setCall(turn, call.id, {
        state: sent.is_error ? "failed" : "done", label: endLabel(call.name, call.input, sent.is_error), change,
      }));
    }
    return results;
  }

  // `item.reads` keeps what was read from each file, so trying again doesn't pay for it twice.
  async function readFiles(item) {
    for (const [i, entry] of item.reads.entries()) {
      if (entry.text || entry.skipped) continue;
      const { name } = entry.file;
      const mark = (patch) => editTurn((turn) => setCall(turn, `file-${i}`, { name: "read_file", message: undefined, ...patch }));
      mark({ state: "running", label: `Reading ${name}` });
      try {
        const upload = await api.upload({ eventId, sessionId: session.sessionId, file: entry.file });
        const answer = await take({ request_id: newId(), kind: "read", file: upload });
        if (answer.stop === "stopped") return false;
        if (!answer.text) throw new StepError("unreadable", "There was nothing to read in it.");
        Object.assign(entry, { text: answer.text, complete: answer.complete !== false });
        mark({ state: "done", label: `Read ${name}` });
      } catch (error) {
        if (stopped()) return false;
        mark({ state: "failed", label: `Couldn't read ${name}`, message: error.message });
        item.dropped = true;
        const others = item.text || item.reads.some((other) => other !== entry && !other.skipped);
        // The file was never part of the conversation, so trying again starts with the file.
        throw new StepError(error.code, `Your message wasn't sent, because ${name} couldn't be read.`, {
          spent: error.details?.spent,
          without: others ? () => {
            entry.skipped = true;
            retryWith(() => messageStep(item))();
          } : null,
        });
      }
    }
    return true;
  }

  // `item.step` is kept, so a message that may have arrived goes out again as the same one.
  async function messageStep(item) {
    if (item.step) return item.step;
    if (!(await readFiles(item))) return null;
    const files = item.reads.filter((entry) => entry.text).map(({ file, text, complete }) => ({ name: file.name, text, complete }));
    const { text, cut } = composeMessage({ text: item.text, files, notes });
    notes = [];
    given.push(text);
    for (const [i, { file }] of item.reads.entries()) {
      if (cut.includes(file.name)) editTurn((turn) => setCall(turn, `file-${i}`, { label: `Read the first part of ${file.name}` }));
    }
    item.step = { request_id: newId(), kind: "message", text };
    return item.step;
  }

  function begin(item) {
    sending = item;
    set({ turns: [...state.turns.map(endCalls), newTurn({ id: item.id, text: item.text, files: item.files.map((file) => file.name) })] });
  }

  function nextStep() {
    const [item, ...queued] = state.queued;
    if (!item) return unsent?.length ? { kind: "results", results: unsent } : null;
    set({ queued });
    begin(item);
    held = () => messageStep(item);
    return held();
  }

  const retryWith = (prepare) => () => {
    if (sending) {
      sending.dropped = false;
      editTurn((turn) => ({ ...turn, unsent: false }));
    }
    drive(prepare);
  };
  const sendQueued = () => state.queued.length && drive(async () => nextStep());

  async function drive(prepare) {
    if (state.working) return;
    const mine = opened;
    stopper = new AbortController();
    const { signal } = stopper;
    again = null;
    without = null;
    held = prepare;
    set({ working: true, problem: null });
    try {
      let step = await prepare();
      while (step && !signal.aborted) {
        // The same id goes with every try, so a step that did arrive is never run twice.
        const sent = { request_id: newId(), ...step };
        held = async () => sent;
        const end = await take(sent.kind === "message" && unsent?.length ? { ...sent, results: unsent } : sent);
        if (signal.aborted) break;
        const calls = end.calls || [];
        if (end.stop === "stopped") throw new StepError("cut", "The reply was cut short.", { cut: true });
        if (end.stop === "max_tokens" && !calls.length) throw new StepError("cut", "The reply was too long and got cut off.", { cut: true });
        unsent = end.stop === "tool_use" ? await runCalls(calls) : calls.map((call) => ({ id: call.id, content: CUT_SHORT, is_error: true }));
        if (signal.aborted) break;
        step = await nextStep();
      }
      if (mine !== opened) return;
      editTurn(endCalls);
      set({ working: false });
      if (sending) {
        const resend = held;
        sending.dropped = true;
        block(new StepError("stopped", "Your message wasn't sent."), retryWith(resend));
      }
      // Words typed before Stop was pressed are what the person wants instead.
      sendQueued();
    } catch (error) {
      if (mine !== opened) return;
      editTurn(endCalls);
      const resend = held;
      const { accepted, cut } = error.details || {};
      // It arrived before, or the reply finished while we waited: the saved conversation says what is left.
      if (error.code === "duplicate" || (error.code === "nothing_to_continue" && error.waited)) redraw();
      else if (error.code === "nothing_to_continue") {
        set({ working: false });
        send({ text: "Continue." });
      } else if (error.code === "confirm_spend") block(error, () => drive(async () => ({ ...(await resend()), confirm: true })));
      else if (error.code === "too_many_steps" || error.code === "conversation_full") block(error, null);
      else if (accepted || cut) block(error, carryOn);
      else block(error, retryWith(resend));
    }
  }

  const carryOn = () => drive(async () => ({ kind: "continue" }));

  const pickUp = (pending) =>
    pending.reply
      ? carryOn()
      : drive(async () => {
        unsent = await runCalls(pending.calls);
        return unsent.length ? { kind: "results", results: unsent } : null;
      });

  async function redraw() {
    const mine = opened;
    stopper = new AbortController();
    const { signal } = stopper;
    set({ working: true, problem: null });
    try {
      const pending = await connect();
      sending = null;
      set({ working: false });
      if (pending && signal.aborted) block(new StepError("interrupted", "The last reply didn't finish."), () => pickUp(pending));
      else if (pending) pickUp(pending);
      else sendQueued();
    } catch (error) {
      if (mine === opened) block(error, redraw);
    }
  }

  // Typing while a question is open answers it; typing while a reply is running waits for the next step.
  function send({ text = "", files = [], reads = files.map((file) => ({ file })) }) {
    const words = text.trim();
    if (state.phase !== "ready" || (!words && !files.length)) return false;
    if (state.question && !files.length) return answer(words);
    // A message that couldn't go out yet goes before this one, unless the person moved on from it.
    const first = !state.working && sending && !sending.dropped ? [sending] : [];
    set({ turns: state.turns.filter((turn) => turn.id !== first[0]?.id), queued: [...first, ...state.queued, { id: newId(), text: words, files, reads }] });
    if (!state.working) sendQueued();
    else if (state.question) answer("They answered with a file. It comes with their next message.");
    return true;
  }

  function answer(words) {
    if (!settleQuestion) return false;
    settleQuestion(words || SKIPPED);
    return true;
  }

  // Messages that never went out, such as the one a full conversation couldn't take, go into the new one.
  const neverSent = () => [sending, ...state.queued].filter((item) => item && !item.dropped);
  async function startOver(modelId, left = neverSent()) {
    await open({ resume: false, modelId });
    if (state.phase === "failed") again = () => startOver(modelId, left);
    else for (const item of left) send(item);
  }

  function stop() {
    stopper.abort();
    settleQuestion?.(null);
  }

  async function undo(turnId) {
    const turn = state.turns.find((item) => item.id === turnId);
    const changes = turn ? openChanges(turn).reverse() : [];
    if (!changes.length || state.working) return null;
    const mark = hooks.mark?.();
    const outcome = await api.undo({ eventId, sessionId: session.sessionId, changeIds: changes.map((change) => change.id) });
    if (outcome.row) hooks.onRow?.(outcome.row, mark);
    set({ turns: markUndone(state.turns, outcome.undone) });
    const titles = changes.filter((change) => outcome.undone.includes(change.id)).map((change) => change.title);
    if (titles.length) note(`The organizer undid: ${[...new Set(titles)].join(", ")}.`);
    return outcome;
  }

  // A fact the next message should carry, such as a section the person edited by hand.
  function note(text) {
    if (!notes.includes(text)) notes.push(text);
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    use(next) {
      hooks = next;
    },
    open,
    send,
    answer,
    stop,
    undo,
    note,
    startOver: (modelId) => startOver(modelId),
    retry: () => again?.(),
    sendWithoutFile: () => without?.(),
    dismiss() {
      again = null;
      without = null;
      set({ problem: null });
      sendQueued();
    },
    refresh: () => (state.phase === "ready" && !state.working ? connect({ quiet: true }).catch(() => {}) : undefined),
    // Ends the run where it is and hands back what never went out.
    close() {
      const left = [sending, ...state.queued].filter(Boolean);
      opened += 1;
      stop();
      sending = null;
      set({ working: false, queued: [] });
      return left;
    },
  };
}
