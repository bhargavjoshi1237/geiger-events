import { requireId } from "../control/ids.js";
import { CONTROL_CAPABILITIES } from "../control/profile.js";
import { eventScope, must, projectScope } from "../control/scope.js";
import { ApiError } from "../staff_access/errors.js";
import { planBasics } from "./basics.js";
import { changeView, findChange, loadRow, retrying, saveChange, undoChanges } from "./changes.js";
import { planDesign } from "./design.js";
import { cutText, eventListText, eventText } from "./event_text.js";
import { findSettings, readSettings } from "./find.js";
import { readLink } from "./link.js";
import { planList } from "./lists.js";
import { refuse } from "./refuse.js";
import { planSettings } from "./settings.js";
import { PAGE_TOOLS, SERVER_TOOLS } from "./tools.js";
import { checkInput } from "./validate.js";

// Runs one tool call as the person: their role decides what is allowed, and their own database access does the work.

const { events: VIEW, edit: EDIT } = CONTROL_CAPABILITIES;
const MOST_EVENTS = 30;
export const access = { forEvent: eventScope, forProject: projectScope };

const TOOLS = new Map(SERVER_TOOLS.map((tool) => [tool.name, tool]));

const WRITES = { update_basics: planBasics, update_list: planList, update_settings: planSettings, update_design: planDesign };

const READS = {
  async read_event({ ctx, scope, deps, now }, { eventId }) {
    if (!eventId || eventId === scope.eventId) return eventText(await loadRow(scope.db, scope.eventId), { now });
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

  find_settings: async ({ scope }, { search }) => findSettings(await loadRow(scope.db, scope.eventId), search),
  read_settings: async ({ scope }, { ids }) => readSettings(await loadRow(scope.db, scope.eventId), ids),
  read_link: ({ deps }, input) => readLink(input, deps),
};

const answer = (content, more = {}) => ({ content, isError: false, row: null, change: null, ...more });

function savedText(row, plan) {
  const live = row.status !== "Draft" ? [`This event is ${row.status}, so people can see this now.`] : [];
  return ["Saved.", ...plan.lines.map((line) => `- ${line.text}${line.id ? ` [${line.id}]` : ""}`), ...(plan.notes || []), ...live].join("\n");
}

async function write({ scope, now }, name, input, { sessionId, turn, callId }) {
  // A call that already went through answers the same again and changes nothing.
  const repeat = async () => {
    const done = await findChange(scope.db, sessionId, callId);
    return done && answer(done.content, { row: await loadRow(scope.db, scope.eventId), change: changeView(done) });
  };
  const before = await repeat();
  if (before) return before;
  if (!scope.allowed[EDIT]) throw refuse("This person's role can't edit the event, so nothing changed. Tell them to ask someone who runs the project.");

  return retrying(async () => {
    const row = await loadRow(scope.db, scope.eventId);
    const plan = WRITES[name](row, input, { now });
    const content = savedText(row, plan);
    const saved = await saveChange(scope, { row, plan, content, now, call: { session_id: sessionId, turn, call_id: callId } });
    if (saved.unchanged) return answer(["Nothing changed, because it's already set that way.", ...(plan.notes || [])].join("\n"));
    if (saved.repeated) return repeat();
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
  requireId(sessionId);
  requireId(turn);
  if (typeof call?.name !== "string" || typeof call.id !== "string" || !call.id || call.id.length > 200) throw new ApiError("invalid_input", 400, "Send the call with its id and name.");
  const scope = await deps.forEvent(ctx, eventId, VIEW, { also: [EDIT] });

  // What the assistant can put right comes back as the call's answer; anything else is a failed request the page can retry.
  try {
    const input = checkInput(toolFor(call.name), call.input);
    const run = { ctx, scope, deps, now };
    if (WRITES[call.name]) return await write(run, call.name, input, { sessionId, turn, callId: call.id });
    return answer(await READS[call.name](run, input));
  } catch (error) {
    if (!(error instanceof ApiError) || error.status === 401 || error.status >= 500) throw error;
    return answer(cutText(error.message), { isError: true });
  }
}

export async function undoCalls(ctx, { eventId, sessionId, changeIds }, deps = access) {
  requireId(sessionId);
  if (!Array.isArray(changeIds) || !changeIds.length || changeIds.length > 200) throw new ApiError("invalid_input", 400, "Send the changes to undo.");
  const ids = [...new Set(changeIds)];
  ids.forEach(requireId);
  return undoChanges(await deps.forEvent(ctx, eventId, EDIT), { sessionId, changeIds: ids });
}
