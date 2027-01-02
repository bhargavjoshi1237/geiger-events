import { givenLink } from "./links.js";
import { composeMessage, parseMessage, quoteOf, repeatMessage, titleFor, withoutPicks } from "./message.js";
import { endLabel, stepNote } from "./steps.js";
import { SUMMED, SUMMING, addCharge, addText, answerText, besides, changesAfter, dropCall, endCalls, filesIn, keptNumber, markUndone, newTurn, openChanges, readHistory, readQuestion, readyCall, savedAt, setCall, startCall, timed } from "./turns.js";

// Runs a conversation from the browser: send a step, run the changes the reply asks for, send back what happened, until a reply asks for nothing.

const SKIPPED = "They skipped this question.";
const CUT_SHORT = "The reply was cut off before this was complete, so nothing changed. Send it again in smaller pieces.";
const RENEW_BEFORE_MS = 3 * 60 * 1000;
const BUSY_TRIES = 8;
const MOST_PICTURES = 5;
// These change nothing, so ones that stand next to each other run at the same time.
const READS = new Set(["read_event", "list_events", "find_settings", "read_settings", "read_link", "read_colours"]);

// What a chat looks like before it has opened. `keepsChats` is whether there is a list of chats to go back to.
export const OPENING = {
  phase: "opening", turns: [], working: false, question: null, problem: null, queued: [], credits: null, model: null, models: [], effort: null, efforts: [], sessionId: null, title: "", context: null, keepsChats: false,
};

// `accepted`: the message is saved, only the reply is missing. `cut`: the reply ended early. `without`: sends the message without the file that failed.
export class StepError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

// What each message from the person carried: its words, and its files.
const givenIn = (messages = []) => messages.filter((message) => message.role === "user" && Array.isArray(message.content))
  .map(({ content }) => ({ text: content.filter((block) => block.type === "text").map((block) => block.text).join("\n"), files: filesIn(content) }))
  .filter(({ text }) => text);

// What the chat shows beside the words of a message that is on its way. One sent again only knows the names.
export const shownWith = ({ shown, picks, files }) => shown ?? { picks: picks.map((pick) => pick.label), files: files.map((file) => file.name) };

// A message with files names each one by its path.
const withFiles = (files) => (files.length ? { files: files.map((file) => file.path) } : {});

// `hooks` are the page's own parts: openScreen, showSection, lookAtPage, takePictures, storePicture and dropPicture for one that goes on the page, seeing, which says in words what they look at when that matters, and onRow, which also gets what `mark` said when the change was asked for. `use` swaps them for newer ones.
export function createRunner({ api, eventId, hooks = {}, newId = () => crypto.randomUUID(), pause = (ms) => new Promise((done) => setTimeout(done, ms)), now = () => Date.now() }) {
  const listeners = new Set();
  let state = OPENING;
  let session = null;
  let stopper = new AbortController();
  let settleQuestion = null;
  // The step last sent, what "Try Again" and "Send Without It" do, results not delivered yet, and facts for the next message.
  let held = null;
  let again = null;
  let without = null;
  // The message being sent, until the server has it, and what every message so far carried.
  let sending = null;
  let given = [];
  let unsent = null;
  let notes = [];
  // Messages a new chat starts with, until it is open.
  let first = [];
  let opened = 0;
  let repeating = false;
  // Pictures the assistant took of the page since the person's last message.
  let pictured = 0;
  // Pictures the person attached since the chat was opened, by name. Only the assistant's provider keeps a copy, so these are the ones that can go on the page.
  const attached = new Map();
  // The thinking level picked in this chat since it was opened.
  let chosen = null;

  const set = (patch) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  const editTurn = (fn) => set({ turns: state.turns.map((turn, i) => (i === state.turns.length - 1 ? timed(turn, fn(turn), now()) : turn)) });
  const stopped = () => stopper.signal.aborted;
  const orStop = (promise) => Promise.race([promise, new Promise((done) => stopper.signal.addEventListener("abort", () => done(null), { once: true }))]);
  // The assistant's own instructions fill part of every chat from the start. The page only counts what was said since.
  const roomIn = (context) => (context ? { used: Math.max(0, context.used - (session.startSize || 0)), limit: context.limit - (session.startSize || 0) } : null);

  function block(error, retry) {
    if (sending) editTurn((turn) => ({ ...turn, unsent: turn.id === sending.id }));
    again = retry;
    without = error.details?.without || null;
    set({ working: false, problem: { code: error.code || "unavailable", message: error.message, spent: error.details?.spent, canRetry: Boolean(retry), canSkipFile: Boolean(without) } });
  }

  // `quiet` keeps what is on screen; otherwise the saved conversation replaces it.
  async function connect({ sessionId = session?.sessionId, resume = true, modelId, quiet = false } = {}) {
    const mine = opened;
    const previous = session?.sessionId;
    const next = await api.open({ eventId, sessionId, resume, modelId });
    // The page closed or opened another conversation while this one was on its way.
    if (mine !== opened) throw new StepError("closed", "");
    session = next;
    const efforts = session.efforts || [];
    // A level chosen here counts from the next message on, so opening the chat again keeps it. A new chat starts at the one the person picked last.
    const wanted = [chosen, session.messages?.length ? null : hooks.usualEffort?.(), session.effort];
    set({ efforts, effort: wanted.find((level) => efforts.includes(level)) ?? null });
    set({ credits: session.credits, model: session.model, models: session.models || [], organizationId: session.organizationId, sessionId: session.sessionId, title: session.title || state.title, context: roomIn(session.context), keepsChats: session.title !== undefined });
    if (quiet && previous === session.sessionId) return null;
    given = givenIn(session.messages);
    const { turns, pending, saved } = readHistory(session.messages, session.changes, newId, session.summaries);
    const known = new Set(saved.map((result) => result.id));
    unsent = [...saved, ...(unsent || []).filter((result) => !known.has(result.id))];
    set({ turns });
    return pending;
  }

  // `items` are messages to send as soon as the chat is open.
  async function open({ items = [], ...options } = {}) {
    const mine = (opened += 1);
    stopper.abort();
    stopper = new AbortController();
    settleQuestion?.(null);
    unsent = null;
    sending = null;
    notes = [];
    attached.clear();
    first = items;
    session = null;
    chosen = null;
    set({ phase: "opening", turns: [], problem: null, question: null, queued: [], working: false, sessionId: options.sessionId ?? null, title: "", context: null });
    try {
      const pending = await connect({ sessionId: null, ...options });
      if (mine !== opened) return;
      first = [];
      set({ phase: "ready" });
      if (session.eventChanged && state.turns.length) note("The event may have changed since this chat was last used.");
      if (pending) block(new StepError("interrupted", "The last reply didn't finish."), () => pickUp(pending));
      for (const item of items) send(item);
    } catch (error) {
      if (mine !== opened) return;
      set({ phase: "failed" });
      block(error, () => open({ items, ...options }));
    }
  }

  async function listen(body) {
    let end = null;
    let started = false;
    const summary = `summary-${newId()}`;
    for await (const event of api.step({ session, body, signal: stopper.signal })) {
      if (event.type === "start") {
        started = true;
        unsent = null;
        if (body.kind === "message") sending = null;
      } else if (event.type === "compacting") editTurn((turn) => setCall(turn, summary, { name: "summary", state: "running", label: SUMMING }));
      else if (event.type === "compacted") {
        editTurn((turn) => addCharge(setCall(turn, summary, { state: "done", label: SUMMED }), event.charged));
        set({ credits: event.credits ?? state.credits, context: roomIn(event.context) ?? state.context });
      } else if (event.type === "text") editTurn((turn) => addText(turn, event.text));
      else if (event.type === "tool_start") editTurn((turn) => startCall(turn, event));
      else if (event.type === "error") throw new StepError(event.code, event.message, { ...(event.spent === undefined ? {} : { spent: event.spent }), accepted: started });
      else if (event.type === "done") end = event;
    }
    if (!end) throw new StepError("dropped", "The connection dropped.");
    if (body.kind === "message") sending = null;
    set({ credits: end.credits ?? state.credits, context: roomIn(end.context) ?? state.context });
    editTurn((turn) => savedAt(addCharge(turn, end.charged), end.position));
    return end;
  }

  // Opens the chat again when its time is up, and waits while the last step is still finishing. No answer means the person pressed Stop.
  async function steadily(run) {
    if (Date.parse(session.expiresAt) - Date.now() < RENEW_BEFORE_MS) await connect({ quiet: true });
    let renewed = false;
    for (let tries = 0; ; tries += 1) {
      try {
        return await run();
      } catch (error) {
        if (stopped()) return null;
        error.waited = tries > 0;
        if (!renewed && (error.code === "session_expired" || error.code === "session_invalid")) {
          renewed = true;
          await connect({ quiet: true });
        } else if (error.code === "busy" && tries < BUSY_TRIES) await pause(1500);
        else throw error;
      }
    }
  }

  const take = async (step) => (await steadily(() => listen(step))) ?? { stop: "stopped", calls: [] };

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

  // Pictures go up the way attached files do, and the answer carries them.
  async function takePictures(call) {
    // A chat service that doesn't list thinking levels yet can't put pictures in an answer either, and the model would judge what it never saw.
    if (!session.efforts) return { content: "You can't take pictures of the page yet. Go by look_at_page, and don't tell the person you saw a picture.", is_error: true };
    const asked = [...new Set([call.input?.sections ?? "top"].flat())].filter((name) => typeof name === "string");
    const wanted = asked.slice(0, MOST_PICTURES - pictured);
    if (!wanted.length) return { content: `You already took ${MOST_PICTURES} pictures for this message. Go by look_at_page from here.`, is_error: true };
    const taken = await orStop(hooks.takePictures({ ...call.input, sections: wanted }));
    if (!taken) return null;
    const { pictures = [], ...said } = taken;
    if (!pictures.length) return said;
    const files = await steadily(() => Promise.all(pictures.map((file) => api.attach({ eventId, session, file, signal: stopper.signal }))));
    if (!files) return null;
    pictured += files.length;
    const rest = asked.slice(wanted.length);
    return { ...said, content: `${said.content}${rest.length ? ` No picture of ${rest.join(", ")}: ${MOST_PICTURES} is the most for one message.` : ""} You can take ${MOST_PICTURES - pictured} more for this message.`, files };
  }

  // The picture goes to the event's own files first, the way an editor puts it there, and the server sets it from that address.
  async function placePicture(call) {
    const { file: name, link } = call.input ?? {};
    if (!name) return link && !fromPerson(link) ? { content: "Only a picture the person attached or gave the address of can go on the page.", is_error: true } : onServer(call);
    const file = attached.get(name);
    if (!file) {
      const names = [...attached.keys()];
      return { content: `There is no picture called "${name}" to take from this chat. ${names.length ? `There is: ${names.join(", ")}.` : "Pictures from before the page was last loaded can't be used any more."} Ask them to attach it again.`, is_error: true };
    }
    const storing = Promise.resolve(hooks.storePicture(file, call.input.place));
    const stored = await orStop(storing);
    if (stopped()) {
      storing.then((left) => left && hooks.dropPicture?.(left)).catch(() => {});
      return null;
    }
    if (!stored) return { content: "The picture couldn't be saved. Only the person who made this event can add pictures to it. Tell them that.", is_error: true };
    const done = await onServer({ ...call, input: { ...call.input, link: stored } });
    if (done.is_error) hooks.dropPicture?.(stored);
    return done;
  }

  // These happen on the page itself; everything else runs on the server.
  const onPage = {
    ask_options: ask,
    place_picture: placePicture,
    open_screen: async (call) => hooks.openScreen(call.input?.section),
    show_section: async (call) => hooks.showSection(call.input?.section),
    look_at_page: async (call) => hooks.lookAtPage(call.input ?? {}),
    take_pictures: takePictures,
    offer_version: async () => ({ content: "They can save it with one click now. Go on with what they asked for." }),
    offer_publish: async () => ({ content: "They can see the checklist and the publish button now. Publishing is theirs to do." }),
  };

  const fromPerson = (link) => givenLink(link, [...given.map(({ text }) => withoutPicks(text)), ...state.turns.flatMap((turn) => turn.parts.map((part) => part.answer || ""))]);

  async function onServer(call) {
    if (call.name === "read_link" && !fromPerson(call.input?.url)) {
      return { content: "Only a link the person gave you can be opened. Ask them to paste this one if it's needed.", is_error: true };
    }
    const body = { eventId, sessionId: session.sessionId, turn: state.turns.at(-1).id, call };
    const mark = hooks.mark?.();
    // Asking twice is safe: the server answers a repeated call without doing it again.
    const outcome = await api.tool(body).catch(() => {
      // Except a version, which would then be there twice.
      if (call.name === "save_version") return { content: "The answer got lost, so the version may be saved or not. Don't save it again. Ask the person to look in Event Versions.", isError: true };
      return api.tool(body);
    });
    if (keptNumber(call.name, outcome.content)) hooks.onVersion?.();
    if (outcome.row) hooks.onRow?.(outcome.row, mark);
    return { content: outcome.content, is_error: outcome.isError === true, change: outcome.change || undefined };
  }

  // What a call gave back, or null when the person pressed Stop.
  async function runCall(call) {
    editTurn((turn) => readyCall(turn, call));
    const result = await Promise.resolve((onPage[call.name] ?? onServer)(call)).catch((error) => ({ content: `This didn't go through: ${error.message}`, is_error: true }));
    if (!result) return null;
    const { change, ...sent } = result;
    editTurn((turn) => setCall(turn, call.id, {
      state: sent.is_error ? "failed" : "done", label: endLabel(call.name, call.input, sent.is_error), message: stepNote(call.name, sent.content, sent.is_error), kept: keptNumber(call.name, sent.content), change,
    }));
    return { id: call.id, ...sent };
  }

  // Results come back in order; a stop leaves the rest out, and the server reports those as not run.
  async function runCalls(calls) {
    const done = new Map((unsent || []).map((result) => [result.id, result]));
    const together = [];
    for (const call of calls) {
      if (READS.has(call.name) && READS.has(together.at(-1)?.[0].name)) together.at(-1).push(call);
      else together.push([call]);
    }
    const results = [];
    for (const group of together) {
      if (stopped() && group.some((call) => !done.has(call.id))) break;
      const answers = await Promise.all(group.map((call) => done.get(call.id) ?? runCall(call)));
      results.push(...answers.filter(Boolean));
      if (answers.includes(null)) break;
    }
    return results;
  }

  // Files go up before their message. `item.attached` keeps the path each one got, so trying again doesn't send it twice.
  async function attachFiles(item) {
    for (const [i, entry] of item.attached.entries()) {
      if (entry.path || entry.skipped) continue;
      // The picture of a part of the page can still be on its way, and may never come.
      entry.file = await orStop(entry.file);
      if (stopped()) return false;
      entry.skipped = !entry.file;
      if (entry.skipped) continue;
      const { name } = entry.file;
      const mark = (patch) => editTurn((turn) => setCall(turn, `file-${i}`, { name: "attach_file", message: undefined, ...patch }));
      mark({ state: "running", label: `Uploading ${name}` });
      try {
        entry.path = await steadily(() => api.attach({ eventId, session, file: entry.file, signal: stopper.signal }));
        if (!entry.path) return false;
        if (!entry.pick && entry.file.type?.startsWith("image/")) attached.set(name, entry.file);
        // The message already shows the file, so nothing more has to be said about it.
        editTurn((turn) => dropCall(turn, `file-${i}`));
      } catch (error) {
        if (stopped()) return false;
        mark({ state: "failed", label: `Couldn't add ${name}`, message: error.message });
        item.dropped = true;
        const others = item.text || item.attached.some((other) => other !== entry && !other.skipped);
        // The file was never part of the conversation, so trying again starts with the file.
        throw new StepError(error.code, `Your message wasn't sent, because ${name} couldn't be added.`, {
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

  // What they are looking at goes with each message on its own, because it changes with one click.
  const withView = () => [...notes, hooks.seeing?.()].filter(Boolean);

  const withEffort = () => (state.effort ? { effort: state.effort } : {});

  // `item.step` is kept, so a message that may have arrived goes out again as the same one.
  async function messageStep(item) {
    if (item.step) return item.step;
    if (!(await attachFiles(item))) return null;
    const files = item.attached.filter((entry) => entry.path).map(({ path, file }) => ({ path, name: file.name }));
    if (!item.notes) [item.notes, notes] = [withView(), []];
    const picks = item.picks.map((pick) => ({ ...pick, picture: item.attached.find((entry) => entry.pick === pick && entry.path)?.file.name }));
    const text = composeMessage({ text: item.text, quote: item.quote, picks, hasFiles: files.length > 0, notes: item.notes });
    given.push({ text, files });
    // The gateway keeps the first name it is given, so only a new chat takes it.
    const title = state.title || titleFor({ text: item.text, files: files.map((file) => file.name) });
    set({ title });
    item.step = { request_id: newId(), kind: "message", text, ...withFiles(files), title, ...withEffort() };
    return item.step;
  }

  function begin(item) {
    sending = item;
    pictured = 0;
    set({ turns: [...state.turns.map(endCalls), newTurn({ id: item.id, text: item.text, quote: item.quote, ...shownWith(item) })] });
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
    let step = null;
    set({ working: true, problem: null });
    // A message still on its way goes again as itself, whatever step came last.
    const resend = () => {
      const [item, last] = [sending, held];
      return retryWith(item ? () => messageStep(item) : last);
    };
    try {
      step = await prepare();
      while (step && !signal.aborted) {
        // The same id goes with every try, so a step that did arrive is never run twice.
        const sent = { request_id: newId(), ...step };
        held = async () => sent;
        editTurn((turn) => ({ ...turn, askedAt: now() }));
        const end = await take(sent.kind === "message" && unsent?.length ? { ...sent, results: unsent } : sent);
        if (signal.aborted || sent.kind === "compact") break;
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
        sending.dropped = true;
        block(new StepError("stopped", "Your message wasn't sent."), resend());
      }
      // Words typed before Stop was pressed are what the person wants instead.
      sendQueued();
    } catch (error) {
      if (mine !== opened) return;
      editTurn(endCalls);
      const last = held;
      const { accepted, cut } = error.details || {};
      const tooLong = error.code === "files_too_long";
      if (sending && (tooLong || error.code === "file_gone")) {
        // It can't go like this: files that are gone are handed over again, and the next message doesn't bring it along.
        sending.dropped = true;
        sending.step = null;
        for (const entry of sending.attached) entry.path = null;
      }
      // It arrived before, or the reply finished while we waited: the saved conversation says what is left.
      if (error.code === "duplicate" || (error.code === "nothing_to_continue" && error.waited)) redraw();
      else if (error.code === "nothing_to_continue") {
        set({ working: false });
        send({ text: "Continue." });
      } else if (error.code === "confirm_spend") block(error, () => drive(async () => ({ ...(await last()), confirm: true })));
      else if (error.code === "too_many_steps" || error.code === "conversation_full" || error.code === "not_found" || tooLong) block(error, null);
      // Asking for a summary again is a new request; the message waiting behind it matters more.
      else if (step?.kind === "compact") block(error, sending ? resend() : error.code === "nothing_to_compact" ? null : compact);
      else if (accepted || cut) block(error, carryOn);
      else block(error, resend());
    }
  }

  // Sums up the older messages now instead of when the chat is full.
  const compact = () => (state.phase === "ready" && state.turns.length ? drive(async () => ({ kind: "compact" })) : undefined);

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

  // Pasted pictures are all called image.png, so one whose name is taken gets a number. The assistant goes by these names.
  function ownNames(files) {
    const taken = new Set([...attached.keys(), ...given.flatMap((message) => message.files.map((file) => file.name)), ...state.queued.flatMap((item) => item.files.map((file) => file.name))]);
    return files.map((file) => {
      let { name } = file;
      for (let n = 2; taken.has(name); n += 1) name = file.name.replace(/(\.[^.]*)?$/, (end) => ` ${n}${end}`);
      taken.add(name);
      return name === file.name ? file : new File([file], name, { type: file.type });
    });
  }

  // Typing while a question is open answers it; typing while a reply is running waits for the next step.
  function send({ text = "", quote = "", files: chosenFiles = [], picks = [], attached: waiting }) {
    const words = text.trim();
    const files = waiting ? chosenFiles : ownNames(chosenFiles);
    const going = waiting ?? [...files.map((file) => ({ file })), ...picks.map((pick) => ({ file: pick.picture, pick }))];
    if (state.phase !== "ready" || (!words && !files.length)) return false;
    if (state.question && !files.length && !picks.length) return answer(words);
    // A message that couldn't go out yet goes before this one, unless the person moved on from it.
    const first = !state.working && sending && !sending.dropped ? [sending] : [];
    set({ turns: state.turns.filter((turn) => turn.id !== first[0]?.id), queued: [...first, ...state.queued, { id: newId(), text: words, quote: quote && quoteOf(quote), files, picks, attached: going }] });
    if (!state.working) sendQueued();
    else if (state.question) answer(`They answered with ${files.length ? "a file" : "a part of the page"}. It comes with their next message.`);
    return true;
  }

  function answer(words) {
    if (!settleQuestion) return false;
    settleQuestion(words || SKIPPED);
    return true;
  }

  // Takes back messages that never went out because the chat is full or gone, so a new chat can start with them.
  function takeUnsent() {
    const left = [sending, ...state.queued].filter(Boolean);
    set({ turns: state.turns.filter((turn) => turn.id !== sending?.id), queued: [], problem: null });
    sending = null;
    return left;
  }

  function stop() {
    stopper.abort();
    settleQuestion?.(null);
  }

  // Everything a reply changed, or only the change with `changeId`.
  async function undo(turnId, changeId) {
    const turn = state.turns.find((item) => item.id === turnId);
    const changes = (turn ? openChanges(turn).reverse() : []).filter((change) => !changeId || change.id === changeId);
    if (!changes.length || state.working) return null;
    const mark = hooks.mark?.();
    const outcome = await api.undo({ eventId, sessionId: session.sessionId, changeIds: changes.map((change) => change.id) });
    if (outcome.row) hooks.onRow?.(outcome.row, mark);
    set({ turns: markUndone(state.turns, outcome.undone) });
    const titles = changes.filter((change) => outcome.undone.includes(change.id)).map((change) => change.title);
    if (titles.length) note(`The organizer undid: ${[...new Set(titles)].join(", ")}.`);
    return outcome;
  }

  // Keeps the event as it was after a reply, or right after one part of it.
  const keepVersion = ({ turnId, partId, name }) =>
    api.version({ eventId, sessionId: session.sessionId, name, changeIds: changesAfter(state.turns, turnId, partId).map((change) => change.id) });

  // Sends the last message once more. What its reply changed is taken back first, so nothing is added twice.
  async function rerun() {
    const turn = state.turns.at(-1);
    if (!turn || !given.length || repeating || sending || state.phase !== "ready" || state.working) return null;
    repeating = true;
    const outcome = await undo(turn.id).finally(() => {
      repeating = false;
    });
    // The person can send something else while the changes are being taken back.
    if (state.working || state.turns.at(-1)?.id !== turn.id) return outcome;
    const { text: last, files } = given.at(-1);
    const text = repeatMessage(last, withView());
    notes = [];
    const said = parseMessage(text);
    set({ queued: [...state.queued, { id: newId(), ...said, shown: besides(files.map((file) => file.name), said), files: [], picks: [], attached: [], step: { request_id: newId(), kind: "message", text, ...withFiles(files), title: state.title, ...withEffort() } }] });
    sendQueued();
    return outcome;
  }

  // Shown at once, and taken back when it couldn't be saved.
  async function rate(turnId, rating) {
    const turn = state.turns.find((item) => item.id === turnId);
    if (!turn?.position) return;
    const show = (value) => set({ turns: state.turns.map((item) => (item.id === turnId ? { ...item, rating: value } : item)) });
    show(rating);
    try {
      await api.manage({ eventId, sessionId: session.sessionId, action: "rate", position: turn.position, rating: rating || 0 });
    } catch (error) {
      show(turn.rating);
      throw error;
    }
  }

  // How hard the assistant thinks, from the next message on.
  function setEffort(level) {
    if (!state.efforts.includes(level)) return;
    chosen = level;
    set({ effort: level });
    hooks.onEffort?.(level);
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
    keepVersion,
    rerun,
    note,
    rate,
    compact,
    takeUnsent,
    setEffort,
    rename: (title) => set({ title }),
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
      const left = [...first, sending, ...state.queued].filter(Boolean);
      opened += 1;
      stop();
      first = [];
      sending = null;
      set({ working: false, queued: [] });
      return left;
    },
  };
}
