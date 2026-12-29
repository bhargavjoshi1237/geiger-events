import { requireId } from "../control/ids.js";
import { ApiError } from "../staff_access/errors.js";
import { notSetUp, present } from "./gateway.js";

// A conversation belongs to the person who opened it. Geiger Dash keeps that record, also after the conversation has ended.
export async function requireOwnSession(ctx, sessionId, deps) {
  requireId(sessionId);
  const db = deps.admin();
  if (!db) throw notSetUp();
  const mine = present(await db.schema("public").rpc("ai_session_owner", { p_session: sessionId, p_user: ctx.principal?.id ?? null }), "agent.owner");
  if (mine !== true) throw new ApiError("not_found", 404, "This conversation has closed. Open it again to keep going.");
}
