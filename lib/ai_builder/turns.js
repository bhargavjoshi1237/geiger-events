import { parseMessage } from "./message.js";
import { endLabel, startingLabel, stepLabel, stepNote } from "./steps.js";

// The conversation as the page shows it: one turn per message, each holding text, steps and questions in order.

// `position` is where the turn's last reply is saved, once it is. `rating` is 1, -1 or null.
export const newTurn = ({ id, text = "", files = [], quote = "", picks = [] }) => ({ id, text, files, quote, picks, parts: [], charged: null, position: null, rating: null });

export const savedAt = (turn, position, rating = null) => (position ? { ...turn, position, rating } : turn);

// Everything said in a turn, as it can be copied or answered.
export const replyText = (turn) => turn.parts.filter((part) => part.type === "text").map((part) => part.text.trim()).filter(Boolean).join("\n\n");

// The whole chat as plain text, to keep or send on.
export function chatText(turns) {
  return turns.flatMap((turn) => {
    const changed = turn.parts.filter((part) => part.change && !part.change.undone).map((part) => part.change.title);
    const reply = [replyText(turn), changed.length ? `Changed: ${changed.join(", ")}` : ""].filter(Boolean).join("\n\n");
    const asked = [...[...turn.picks, ...turn.files].map((name) => `[${name}]`), turn.text].filter(Boolean).join("\n");
    return [asked && `You:\n${asked}`, reply && `Assistant:\n${reply}`].filter(Boolean);
  }).join("\n\n");
}

export const SUMMING = "Summing up older messages to make room";
export const SUMMED = "Summed up older messages to make room";

export function addText(turn, text) {
  const last = turn.parts.at(-1);
  if (last?.type === "text") return { ...turn, parts: [...turn.parts.slice(0, -1), { ...last, text: last.text + text }] };
  return { ...turn, parts: [...turn.parts, { type: "text", id: `text-${turn.parts.length}`, text }] };
}

export function setCall(turn, id, patch) {
  if (!turn.parts.some((part) => part.id === id)) return { ...turn, parts: [...turn.parts, { type: "call", id, ...patch }] };
  return { ...turn, parts: turn.parts.map((part) => (part.id === id ? { ...part, ...patch } : part)) };
}

export const startCall = (turn, { id, name }) => setCall(turn, id, { name, state: "running", label: startingLabel(name) });

export const dropCall = (turn, id) => ({ ...turn, parts: turn.parts.filter((part) => part.id !== id) });

const isGoing = (part) => part?.state === "running" || part?.state === "waiting";

// When each part began and ended. A saved chat doesn't know, so its steps show no time.
export function timed(before, after, now) {
  if (before.parts === after.parts) return after;
  const known = new Map(before.parts.map((part) => [part.id, part]));
  return {
    ...after,
    parts: after.parts.map((part) => {
      const was = known.get(part.id);
      if (was === part) return part;
      const again = was && !isGoing(was) && isGoing(part);
      return { ...part, from: (!again && was?.from) || now, to: isGoing(part) ? null : now };
    }),
  };
}

const COLOUR = /^#[0-9a-f]{6}$/i;
const isText = (value) => typeof value === "string" && value.trim() !== "";

export function readQuestion(input) {
  const options = (Array.isArray(input?.options) ? input.options : [])
    .filter((option) => isText(option?.label))
    .map((option) => ({ label: option.label.trim(), detail: isText(option.detail) ? option.detail.trim() : "", recommended: option.recommended === true, colour: COLOUR.test(option.colour) ? option.colour : "" }));
  return isText(input?.question) && options.length ? { question: input.question.trim(), options, multiple: input.multiple === true } : null;
}

export const readyCall = (turn, { id, name, input }) =>
  setCall(turn, id, { name, input, state: "running", label: stepLabel(name, input, false), ...(name === "ask_options" ? readQuestion(input) : null) });

// Whatever was still going when a reply ended never happened.
export const endCalls = (turn) => ({
  ...turn,
  parts: turn.parts.map((part) => (isGoing(part) ? { ...part, state: "stopped" } : part)),
});

export const addCharge = (turn, amount) => ({ ...turn, charged: (turn.charged ?? 0) + (Number(amount) || 0) });

export const turnChanges = (turn) => turn.parts.map((part) => part.change).filter(Boolean);

export const onPhone = (change) => change.title === "Phone page";

export const openChanges = (turn) => turnChanges(turn).filter((change) => !change.undone);

// Changes made after one reply, or after one part of it, that are still on the event.
export function changesAfter(turns, turnId, partId) {
  const at = turns.findIndex((turn) => turn.id === turnId);
  if (at < 0) return [];
  const { parts } = turns[at];
  const rest = partId ? parts.slice(parts.findIndex((part) => part.id === partId) + 1) : [];
  return [{ parts: rest }, ...turns.slice(at + 1)].flatMap(openChanges);
}

export const markUndone = (turns, ids) =>
  turns.map((turn) => ({
    ...turn,
    parts: turn.parts.map((part) => (part.change && ids.includes(part.change.id) ? { ...part, change: { ...part.change, undone: true } } : part)),
  }));

export const answerText = (content) => (content === "They skipped this question." ? "Skipped" : content);

// A version the assistant saved itself is known by the number in what it was told, live and in a saved chat.
export const keptNumber = (name, content) => (["save_version", "offer_version"].includes(name) && Number(/^Saved as Version (\d+)\./.exec(content)?.[1])) || undefined;

function finishedCall(turn, call, result, change) {
  const failed = result.is_error === true;
  if (call.name === "ask_options") return setCall(turn, call.id, { answer: failed ? null : answerText(result.content), state: failed ? "stopped" : "done" });
  return setCall(turn, call.id, {
    state: failed ? "failed" : "done",
    label: endLabel(call.name, call.input, failed),
    message: stepNote(call.name, result.content, failed),
    kept: keptNumber(call.name, result.content),
    change,
  });
}

// The files the person sent with a saved message: where each one is, and what it's called. Pictures the assistant took belong to its call.
export const filesIn = (blocks) => blocks.filter((block) => block.type === "file" && !block.tool_use_id).map(({ path, name }) => ({ path, name }));

// What a sent message shows beside its words: the parts pointed at, and its files without the pictures of those parts.
export const besides = (names, said) => ({ picks: said.picks.map((pick) => pick.label), files: [...names.filter((name) => !said.picks.some((pick) => pick.picture === name)), ...said.files] });

// Rebuilds the turns from a saved conversation, and says what was left unfinished: calls nobody answered, or a message nobody replied to.
// `saved` holds results for calls that did change the event but were never reported back. `summaries` says up to which messages the chat was summed up.
export function readHistory(messages = [], changes = [], newId = () => crypto.randomUUID(), summaries = []) {
  const byCall = new Map(changes.map((change) => [change.callId, change]));
  const turns = [];
  const summed = [...summaries];
  let calls = [];
  const edit = (fn) => {
    if (!turns.length) turns.push(newTurn({ id: newId() }));
    turns[turns.length - 1] = fn(turns.at(-1));
  };

  for (const message of messages) {
    const blocks = Array.isArray(message.content) ? message.content : [];
    if (message.role === "user") {
      for (const block of blocks) {
        if (block.type === "tool_result") {
          const call = calls.find((item) => item.id === block.tool_use_id);
          if (call) edit((turn) => finishedCall(turn, call, block, byCall.get(call.id)));
        }
      }
      calls = [];
      const text = blocks.filter((block) => block.type === "text").map((block) => block.text).join("\n");
      const said = parseMessage(text);
      if (text) turns.push(newTurn({ id: newId(), ...said, ...besides(filesIn(blocks).map((file) => file.name), said) }));
      // What the replies to it cost; a copied chat has none.
      if (Number(message.charged) > 0) edit((turn) => addCharge(turn, message.charged));
    } else {
      calls = [];
      // The reply right after the summed-up messages came before the summary was written.
      while (message.position > summed[0] + 1) {
        const id = `summary-${summed.shift()}`;
        edit((turn) => setCall(turn, id, { name: "summary", state: "done", label: SUMMED }));
      }
      edit((turn) => savedAt(turn, message.position, message.rating));
      for (const block of blocks) {
        if (block.type === "text") edit((turn) => addText(turn, block.text));
        if (block.type === "tool_use") {
          calls.push({ id: block.id, name: block.name, input: block.input });
          edit((turn) => readyCall(turn, block));
        }
      }
    }
  }

  const saved = [];
  for (const call of calls) {
    const change = byCall.get(call.id);
    if (!change) continue;
    const result = { id: call.id, content: `Saved. ${[change.title, ...(change.details || [])].join("\n")}` };
    saved.push(result);
    edit((turn) => finishedCall(turn, call, result, change));
  }
  const pending = calls.length ? { calls } : messages.at(-1)?.role === "user" ? { reply: true } : null;
  return { turns: turns.map(endCalls), pending, saved };
}

const STANDS_ALONE = { ask_options: "question", offer_publish: "publish", offer_version: "version", save_version: "version" };

// Neighbouring steps read as one group; text, questions and the cards that ask for a click stand on their own.
export function groupParts(parts) {
  const groups = [];
  for (const part of parts) {
    const type = part.type === "text" ? "text" : STANDS_ALONE[part.name] || "steps";
    const last = groups.at(-1);
    if (type === "steps" && last?.type === "steps") last.parts.push(part);
    else groups.push({ type, id: part.id, parts: [part] });
  }
  return groups;
}
