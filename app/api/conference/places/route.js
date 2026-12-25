import { recordById, rows } from "@/lib/conference/db";
import { cleanEmail } from "@/lib/messaging/people";
import { readJson, requireUuid, withStaff } from "@/lib/messaging/guard";
import { ApiError } from "@/lib/staff_access/errors";

// POST { sessionId, email, action: "add" | "remove" }: the team changes who is on a session. Adding by hand goes past the limit on purpose.
export async function POST(request) {
  const body = await readJson(request);
  let session;
  const project = async (sb) => {
    session = await recordById(sb, requireUuid(body.sessionId, "session"), "session");
    if (!session) throw new ApiError("not_found", 404, "That session wasn't found.");
    return session.project_id;
  };
  return withStaff(request, project, "events.event.edit", async ({ sb }) => {
    const email = cleanEmail(body.email);
    if (!email) throw new ApiError("invalid_request", 400, "Enter a valid email address.");
    if (body.action === "remove") return rows(sb.rpc("leave_session_place", { p_session: session.id, p_email: email }), "leave");
    const result = await rows(sb.rpc("take_session_place", { p_session: session.id, p_email: email, p_name: "", p_source: "team" }), "take");
    if (result.error) throw new ApiError("conflict", 409, "Set the session to Scheduled or Live first.");
    if (result.already) throw new ApiError("conflict", 409, result.status === "waiting" ? "They're on the waiting list. Raise the number of places to let them in." : "They already have this session.");
    return result;
  });
}
