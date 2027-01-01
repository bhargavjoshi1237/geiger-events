import { createHash, randomBytes, randomUUID } from "node:crypto";

import { userDb } from "../control/boundary.js";
import { requireId } from "../control/ids.js";
import { CONTROL_CAPABILITIES } from "../control/profile.js";
import { projectPermissions } from "../control/scope.js";
import { ApiError } from "../staff_access/errors.js";
import { sessionChanges } from "./changes.js";
import { gatewayKeys, gatewayUrl, notSetUp, present } from "./gateway.js";
import { INSTRUCTIONS } from "./instructions.js";
import { requireOwnSession } from "./owner.js";
import { access } from "./run.js";
import { TOOLS, VERSION } from "./tools.js";

// Opens a conversation about one event, says whether AI can be used, and takes in files. Conversations and credits live with the gateway, in Geiger Dash's tables.

const { edit: EDIT } = CONTROL_CAPABILITIES;
const MATERIAL = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf" };
const MAX_FILE = 10 * 1024 * 1024;
const NO_ID = "00000000-0000-0000-0000-000000000000";
// What the instructions and tools add to every chat, sized the way the gateway does it: three bytes a token.
const START_SIZE = Math.ceil((Buffer.byteLength(INSTRUCTIONS) + Buffer.byteLength(JSON.stringify(TOOLS))) / 3);

const REFUSED = {
  no_organization: [409, "This project isn't part of an organization, so it has no AI credits to use."],
  many_organizations: [409, "This project is in more than one organization, so we can't tell whose AI credits to use."],
  not_allowed: [403, "Only members of this project's organization can use AI here."],
  not_found: [404, "This chat isn't there any more."],
};

export const services = { ...access, member: projectPermissions, person: userDb, keys: gatewayKeys };

function admin(deps) {
  const db = deps.admin();
  if (!db) throw notSetUp();
  return db;
}

const shared = (db) => db.schema("public");

// Something else changed the event since this chat was last used, so what the chat knows about it may be old.
async function changedSince(db, eventId, usedAt) {
  if (!usedAt) return false;
  const { data } = await db.from("events").select("updated_at").eq("id", eventId).maybeSingle();
  return Date.parse(data?.updated_at) > Date.parse(usedAt);
}

// `sessionId` opens that chat, `resume` the latest one; without either, a new chat starts.
export async function openSession(ctx, { eventId, sessionId, resume, modelId }, deps = services) {
  if (sessionId) requireId(sessionId);
  const scope = await deps.forEvent(ctx, eventId, EDIT);
  const keys = await deps.keys();
  if (!keys.length) throw notSetUp();

  // Only the token's hash is stored, so nobody can use a conversation by reading the database.
  const token = randomBytes(32).toString("base64url");
  const opened = present(
    await shared(admin(deps)).rpc("ai_open_session", {
      p: {
        user_id: ctx.principal.id,
        project_id: scope.projectId,
        product: "events",
        subject_id: eventId,
        session_id: sessionId || null,
        model_id: typeof modelId === "string" && modelId ? modelId : null,
        keys,
        resume: resume === true,
        version: VERSION,
        instructions: INSTRUCTIONS,
        tools: TOOLS,
        token_hash: createHash("sha256").update(token).digest("hex"),
      },
    }),
    "agent.session",
  );
  if (opened?.error) {
    const [status, message] = REFUSED[opened.error] || [];
    throw status ? new ApiError(opened.error, status, message) : notSetUp();
  }
  const [changes, eventChanged] = await Promise.all([sessionChanges(scope.db, eventId, opened.sessionId), changedSince(scope.db, eventId, opened.usedAt)]);
  return { ...opened, token, gatewayUrl: gatewayUrl(), startSize: START_SIZE, changes, eventChanged };
}

// Whether to offer AI at all. Every entry point asks this first, so anything missing is an answer and not an error.
export async function agentStatus(ctx, projectId, deps = services) {
  const off = { ready: false, credits: null };
  try {
    // Being on the project is enough here; opening a conversation checks the event itself.
    await deps.member(ctx, projectId, [EDIT]);
    const mine = deps.person(ctx.token);
    const [keys, links, changes] = await Promise.all([
      deps.keys(),
      shared(admin(deps)).from("organization_project").select("organisition").eq("project", projectId),
      mine.from("agent_changes").select("id").limit(1),
    ]);
    present(changes, "agent.status");
    const organizations = [...new Set((links.data || []).map((link) => link.organisition))];
    const credits = await shared(mine).rpc("ai_credits", { p_org: organizations.length === 1 ? organizations[0] : NO_ID });
    return keys.length && !credits.error ? { ready: true, credits: credits.data ?? null } : off;
  } catch (error) {
    if (!(error instanceof ApiError)) console.error("[agent.status]", error);
    return off;
  }
}

export async function materialUpload(ctx, { eventId, sessionId, type, size }, deps = services) {
  await Promise.all([deps.forEvent(ctx, eventId, EDIT), requireOwnSession(ctx, sessionId, deps)]);
  const extension = Object.hasOwn(MATERIAL, String(type)) ? MATERIAL[type] : null;
  if (!extension) throw new ApiError("invalid_input", 400, "Use a JPG, PNG, WebP, GIF or PDF.");
  if (!Number.isInteger(size) || size < 1) throw new ApiError("invalid_input", 400, "That file is empty.");
  if (size > MAX_FILE) throw new ApiError("too_large", 413, "That file is over 10 MB. Use a smaller copy.");

  const { data, error } = await admin(deps).storage.from("ai-material").createSignedUploadUrl(`${sessionId}/${randomUUID()}.${extension}`);
  if (error) {
    console.error("[agent.material]", error.message);
    throw new ApiError("service_unavailable", 503, "Couldn't get ready for that file. Try again.");
  }
  return { path: data.path, uploadUrl: data.signedUrl };
}
