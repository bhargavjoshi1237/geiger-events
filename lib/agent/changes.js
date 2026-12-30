import { must } from "../control/scope.js";
import { ApiError } from "../staff_access/errors.js";
import { unsetDeals } from "./deals.js";
import { applyEdits, readAt, recordEdits, same, sourceOf, touched } from "./edits.js";
import { present } from "./gateway.js";

// Saves what the assistant changed together with a record of it, and takes changes back.

const VIEW_COLUMNS = "id,turn,call_id,title,details,section,undone_at,created_at";
const TRIES = 3;

export const changeView = (row) => ({
  id: row.id,
  turn: row.turn,
  callId: row.call_id,
  title: row.title,
  details: row.details || [],
  section: row.section,
  undone: Boolean(row.undone_at),
  at: row.created_at,
});

export async function loadRow(db, eventId) {
  const row = must(await db.from("events").select("*").eq("id", eventId).is("deleted_at", null).maybeSingle(), "agent.event");
  if (!row) throw new ApiError("not_found", 404, "Event not found.");
  return row;
}

export async function findChange(db, { eventId, sessionId, callId }) {
  return present(await db.from("agent_changes").select("*").eq("event_id", eventId).eq("session_id", sessionId).eq("call_id", callId).maybeSingle(), "agent.change");
}

export async function sessionChanges(db, eventId, sessionId) {
  const rows = present(await db.from("agent_changes").select(VIEW_COLUMNS).eq("session_id", sessionId).eq("event_id", eventId).order("created_at", { ascending: true }), "agent.changes");
  return rows.map(changeView);
}

// The database refuses to save over anything that moved since `row` was read, so an edit made at the same moment is never lost.
async function save(db, eventId, { seen, next }, more) {
  const result = await db.rpc("agent_save", { p_event: eventId, p_seen: seen, p_next: next, ...more });
  // The same call was saved a moment ago. The next try finds it.
  if (result.error?.code === "23505") return { conflict: true };
  const saved = present(result, "agent.save");
  if (saved.missing) throw new ApiError("not_found", 404, "Event not found.");
  return saved;
}

// Reads the event, works out the change and saves it, starting over when someone else got there first.
export async function retrying(work) {
  for (let i = 0; i < TRIES; i += 1) {
    const done = await work();
    if (!done.conflict) return done;
  }
  throw new ApiError("busy", 409, "Someone else is editing this event right now, so nothing changed. Read it again before trying once more.");
}

export async function saveChange({ db, eventId }, { row, plan, call, content, now = new Date() }) {
  const source = sourceOf(row);
  const { edits, before, after } = recordEdits(source, plan.edits);
  if (!edits.length) return { unchanged: true };
  const values = touched(source, applyEdits(source, edits), edits.map((edit) => edit.path));
  // A draft the assistant worked on needs the person's own final look before it can be published.
  if (row.status === "Draft" && !source.metadata.draftCheck) {
    values.seen.metadata.draftCheck = null;
    values.next.metadata.draftCheck = { version: 1, source: "ai", createdAt: now.toISOString(), final: "open", items: [] };
  }
  const record = { ...call, target: plan.target, title: plan.title, section: plan.section, details: plan.lines.map((line) => line.text), before, after, content };
  return save(db, eventId, values, { p_change: record });
}

const ticketIds = (source) => (Array.isArray(source.metadata.tickets) ? source.metadata.tickets : []).map((ticket) => String(ticket?.id));

// Why going back would take something from buyers or give it away, or "".
function harm(now, next) {
  const [had, left] = [ticketIds(now), ticketIds(next)];
  if (had.some((id) => !left.includes(id) && Number(now.metadata.ticketSold?.[id]) > 0)) return "People already hold these tickets.";
  if (had.length && !left.length && now.columns.status !== "Draft") return "The event would have no tickets left, and people could register for free.";
  if (unsetDeals(next.metadata).some((key) => !unsetDeals(now.metadata).includes(key))) return "Buyers get this discount now. Turn it off first.";
  return "";
}

function takeBack(now, change) {
  if (change.undone_at) return { reason: "It was already undone." };
  if (change.after.some((entry) => !same(readAt(now, entry.path), entry.value))) return { reason: "It was changed again after this, so it was left as it is." };
  const next = applyEdits(now, change.before.toReversed());
  const reason = harm(now, next);
  return reason ? { reason } : { next };
}

const chosen = async (db, { eventId, sessionId, changeIds }) => present(await db.from("agent_changes").select("*").eq("session_id", sessionId).eq("event_id", eventId).in("id", changeIds), "agent.undo");
// Newest first, so a value changed twice goes back step by step.
const newestFirst = (changes) => changes.toSorted((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

// A setting that wasn't there yet. A version can't leave one out, so it holds an empty one instead.
const emptyLike = (value) => (Array.isArray(value) ? [] : value && typeof value === "object" ? {} : null);

// Keeps the event as a version without these changes. The event itself stays as it is, so only what was changed again since can't be left out.
export async function keepVersion({ db, eventId }, { sessionId, changeIds, name }) {
  const row = await loadRow(db, eventId);
  const start = sourceOf(row);
  let now = start;
  const [paths, skipped] = [[], []];
  const found = changeIds.length ? await chosen(db, { eventId, sessionId, changeIds }) : [];
  for (const change of newestFirst(found)) {
    if (change.undone_at) continue;
    if (change.after.some((entry) => !same(readAt(now, entry.path), entry.value))) skipped.push(change.title);
    else {
      now = applyEdits(now, change.before.toReversed());
      paths.push(...change.before.map((entry) => entry.path));
    }
  }
  const { next } = touched(start, now, paths);
  for (const key of Object.keys(next.metadata)) next.metadata[key] ??= emptyLike(start.metadata[key]);
  const saved = present(await db.rpc("save_event_version", { p_event: eventId, p_name: name, p_patch: next }), "agent.version");
  if (!saved?.id) throw new ApiError("not_found", 404, "Event not found.");
  return { id: saved.id, number: saved.number, skipped: [...new Set(skipped)] };
}

export function undoChanges({ db, eventId }, { sessionId, changeIds }) {
  return retrying(async () => {
    const row = await loadRow(db, eventId);
    const found = await chosen(db, { eventId, sessionId, changeIds });
    const start = sourceOf(row);
    let now = start;
    const [undone, skipped] = [[], changeIds.filter((id) => !found.some((change) => change.id === id)).map((id) => ({ id, title: "", reason: "It isn't part of this chat." }))];
    for (const change of newestFirst(found)) {
      const { next, reason } = takeBack(now, change);
      if (reason) skipped.push({ id: change.id, title: change.title, reason });
      else {
        now = next;
        undone.push(change);
      }
    }
    if (!undone.length) return { row: null, undone: [], skipped };
    const paths = undone.flatMap((change) => change.before.map((entry) => entry.path));
    const saved = await save(db, eventId, touched(start, now, paths), { p_undone: undone.map((change) => change.id) });
    return saved.conflict ? saved : { row: saved.row, undone: undone.map((change) => change.id), skipped };
  });
}
