import { requireId } from "../control/ids.js";
import { CONTROL_CAPABILITIES } from "../control/profile.js";
import { ApiError } from "../staff_access/errors.js";
import { notSetUp, present } from "./gateway.js";
import { access } from "./run.js";

// A person's chats about one event. They are kept in Geiger Dash's tables, which check that each one is this person's.

const { edit: EDIT } = CONTROL_CAPABILITIES;

const REFUSED = {
  not_found: [404, "This chat isn't there any more."],
  busy: [409, "This chat is still working. Stop it first."],
  nothing_to_copy: [409, "There is no finished reply to copy yet."],
};

async function ask(ctx, eventId, name, input, deps) {
  const scope = await deps.forEvent(ctx, eventId, EDIT);
  const db = deps.admin();
  if (!db) throw notSetUp();
  const p = { user_id: ctx.principal.id, project_id: scope.projectId, product: "events", subject_id: eventId, ...input };
  const answer = present(await db.schema("public").rpc(name, { p }), "agent.chats");
  if (answer?.error) {
    const [status, message] = REFUSED[answer.error] || [400, "That didn't work. Check it and try again."];
    throw new ApiError(answer.error, status, message);
  }
  return answer;
}

export async function listChats(ctx, eventId, deps = access) {
  return { chats: await ask(ctx, eventId, "ai_list_sessions", {}, deps) };
}

const text = (value) => (typeof value === "string" ? value : null);
const whole = (value) => (Number.isInteger(value) ? value : null);

export async function manageChat(ctx, { eventId, sessionId, action, title, pinned, position, rating }, deps = access) {
  requireId(sessionId);
  if (action === "rate" && ![-1, 0, 1].includes(rating)) throw new ApiError("invalid_input", 400, "Send a rating of 1, 0 or -1.");
  return ask(ctx, eventId, "ai_manage_session", {
    session_id: sessionId, action: text(action), title: text(title), pinned: pinned === true, position: whole(position), rating: whole(rating),
  }, deps);
}
