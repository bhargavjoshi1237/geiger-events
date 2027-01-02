import { createHash } from "node:crypto";

import { requireId } from "../control/ids.js";
import { CONTROL_CAPABILITIES } from "../control/profile.js";
import { eventScope, must, projectScope } from "../control/scope.js";
import { ApiError } from "../staff_access/errors.js";
import { adminClient } from "../supabase/admin.js";
import { planBasics } from "./basics.js";
import { planBlocks } from "./blocks.js";
import { changeView, findChange, keepVersion, loadRow, retrying, saveChange, undoChanges } from "./changes.js";
import { planDesign } from "./design.js";
import { cutText, eventListText, eventText } from "./event_text.js";
import { findSettings, readSettings } from "./find.js";
import { planLanguages } from "./languages.js";
import { loadLibrary } from "./library.js";
import { readLink } from "./link.js";
import { planList } from "./lists.js";
import { requireOwnSession } from "./owner.js";
import { planPhone } from "./phone.js";
import { readColours } from "./picture.js";
import { planPicture } from "./place_picture.js";
import { refuse } from "./refuse.js";
import { planSettings } from "./settings.js";
import { PAGE_TOOLS, SERVER_TOOLS } from "./tools.js";
import { checkInput } from "./validate.js";

// Runs one tool call as the person: their role decides what is allowed, and their own database access does the work.

const { events: VIEW, edit: EDIT } = CONTROL_CAPABILITIES;
const MOST_EVENTS = 30;
export const access = { forEvent: eventScope, forProject: projectScope, admin: adminClient };

const keepNamed = async ({ scope }, { name }, { sessionId }) => {
  if (!scope.allowed[EDIT]) throw refuse("This person's role can't edit the event, so no version was saved.");
  const saved = await keepVersion(scope, { sessionId, changeIds: [], name: name.trim() });
  return `Saved as Version ${saved.number}.`;
};

const TOOLS = new Map(SERVER_TOOLS.map((tool) => [tool.name, tool]));

const WRITES = { update_basics: planBasics, update_list: planList, update_settings: planSettings, update_design: planDesign, update_phone: planPhone, update_blocks: planBlocks, place_picture: planPicture, translate_page: planLanguages };
// The calls that name one of the project's ticket types or speakers.
const PICKS = { update_list: ["event.tickets", "tickets"], update_settings: ["event.speakers", "speakers"] };

const withChoices = (scope) => Promise.all([loadRow(scope.db, scope.eventId), loadLibrary(scope.db, scope.projectId)]);

const READS = {
  async read_event({ ctx, scope, deps, now }, { eventId }) {
    if (!eventId || eventId === scope.eventId) {
      const [row, library] = await withChoices(scope);
      return eventText(row, { now, library });
    }
    const missing = () => refuse("There is no event with that id in this project. Use list_events to find it.");
    const other = await deps.forEvent(ctx, eventId, VIEW).catch((error) => {
      throw error.status === 404 ? missing() : error;
    });
    if (other.projectId !== scope.projectId) throw missing();
    return eventText(await loadRow(scope.db, eventId), { now, other: true });
  },

  async list_events({ ctx, scope, deps }, { search }) {
    // Someone whose role covers only some events doesn't get to see the names of the others.
    await deps.forProject(ctx, scope.projectId, VIEW);
    let query = scope.db.from("events").select("id,name,event_date,status,venue").eq("project_id", scope.projectId).is("deleted_at", null);
    if (search?.trim()) query = query.ilike("name", `%${search.trim().replace(/[\\%_]/g, "\\$&")}%`);
    return eventListText(must(await query.order("created_at", { ascending: false }).limit(MOST_EVENTS), "agent.events"), scope.eventId);
  },

  async find_settings({ scope }, { search }) {
    const [row, library] = await withChoices(scope);
    return findSettings(row, search, library);
  },
  async read_settings({ scope }, { ids, offset = 0 }) {
    const [row, library] = await withChoices(scope);
    return readSettings(row, ids, Math.max(0, offset), library);
  },
  read_link: ({ deps }, input) => readLink(input, deps),
  read_colours: async ({ scope, deps }, input) => readColours(await loadRow(scope.db, scope.eventId), input, deps),
};

const answer = (content, more = {}) => ({ content, isError: false, row: null, change: null, ...more });

function savedText(row, plan) {
  const live = row.status !== "Draft" ? [`This event is ${row.status}, so people can see this now.`] : [];
  return ["Saved.", ...plan.lines.map((line) => `- ${line.text}${line.id ? ` [${line.id}]` : ""}`), ...(plan.notes || []), ...live].join("\n");
}

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
// The same work gives the same mark, whatever order its fields arrive in.
const sorted = (_key, value) => (isObject(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value);
// An attached picture is stored again when its call is, so its new address doesn't make it another change.
const workOf = (name, { link, ...input }) => (name === "place_picture" && input.file ? input : { link, ...input });
const markOf = (name, input) => createHash("sha256").update(JSON.stringify([name, workOf(name, input)], sorted)).digest("hex").slice(0, 32);

async function write({ scope, now }, name, input, { sessionId, turn, callId }) {
  const mark = markOf(name, input);
  const library = PICKS[name]?.includes(input.id) ? await loadLibrary(scope.db, scope.projectId) : undefined;

  return retrying(async () => {
    const row = await loadRow(scope.db, scope.eventId);
    // Looked up after the event is read, so a copy of this call that finished in between is either found here or stops the save.
    const done = await findChange(scope.db, { eventId: scope.eventId, sessionId, callId });
    if (done && done.input_mark !== mark) throw refuse("This call's id was already used for another change, so nothing was done. Send it again as a new call.");
    if (done) return answer(done.content, { row: await loadRow(scope.db, scope.eventId), change: changeView(done) });
    if (!scope.allowed[EDIT]) throw refuse("This person's role can't edit the event, so nothing changed. Tell them to ask someone who runs the project.");

    const plan = WRITES[name](row, input, { now, library });
    const content = savedText(row, plan);
    const saved = await saveChange(scope, { row, plan, content, now, call: { session_id: sessionId, turn, call_id: callId, input_mark: mark } });
    if (saved.unchanged) return answer(["Nothing changed, because it's already set that way.", ...(plan.notes || [])].join("\n"));
    return saved.conflict ? saved : answer(content, { row: saved.row, change: changeView(saved.change) });
  });
}

function toolFor(name) {
  const tool = TOOLS.get(name);
  if (tool) return tool;
  if (PAGE_TOOLS.some((item) => item.name === name)) throw refuse(`${name} runs in the page, so it can't be run here.`);
  throw refuse(`There is no tool called "${String(name).slice(0, 60)}". The tools are: ${[...SERVER_TOOLS, ...PAGE_TOOLS].map((item) => item.name).join(", ")}.`);
}

export async function runCall(ctx, body, deps = access, now = new Date()) {
  const { eventId, sessionId, turn, call } = body;
  requireId(turn);
  if (typeof call?.name !== "string" || typeof call.id !== "string" || !call.id || call.id.length > 200) throw new ApiError("invalid_input", 400, "Send the call with its id and name.");
  const [scope] = await Promise.all([deps.forEvent(ctx, eventId, VIEW, { also: [EDIT] }), requireOwnSession(ctx, sessionId, deps)]);

  // What the assistant can put right comes back as the call's answer; anything else is a failed request the page can retry.
  try {
    const input = checkInput(toolFor(call.name), call.input);
    const run = { ctx, scope, deps, now };
    if (call.name === "save_version") return answer(await keepNamed(run, input, { sessionId }));
    if (WRITES[call.name]) return await write(run, call.name, input, { sessionId, turn, callId: call.id });
    return answer(await READS[call.name](run, input));
  } catch (error) {
    if (!(error instanceof ApiError) || error.status === 401 || error.status >= 500) throw error;
    return answer(cutText(error.message), { isError: true });
  }
}

function readIds(changeIds, message) {
  if (!Array.isArray(changeIds) || changeIds.length > 200) throw new ApiError("invalid_input", 400, message);
  const ids = [...new Set(changeIds)];
  ids.forEach(requireId);
  return ids;
}

// Keeps the event as it was at some point in a chat, without the changes that chat made after it.
export async function versionOf(ctx, { eventId, sessionId, changeIds = [], name = "" }, deps = access) {
  const ids = readIds(changeIds, "Send the changes to leave out.");
  if (typeof name !== "string" || name.length > 120) throw new ApiError("invalid_input", 400, "Use a name of 120 characters or fewer.");
  const [scope] = await Promise.all([deps.forEvent(ctx, eventId, EDIT), requireOwnSession(ctx, sessionId, deps)]);
  return keepVersion(scope, { sessionId, changeIds: ids, name: name.trim() });
}

export async function undoCalls(ctx, { eventId, sessionId, changeIds }, deps = access) {
  const ids = readIds(changeIds, "Send the changes to undo.");
  if (!ids.length) throw new ApiError("invalid_input", 400, "Send the changes to undo.");
  const [scope] = await Promise.all([deps.forEvent(ctx, eventId, EDIT), requireOwnSession(ctx, sessionId, deps)]);
  return undoChanges(scope, { sessionId, changeIds: ids });
}
