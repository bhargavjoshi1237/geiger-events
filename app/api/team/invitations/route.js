import { underLimit } from "@/lib/net/public_limit";
import { ownBaseUrl } from "@/lib/net/return_url";
import { UUID_RE, json, userClient } from "@/lib/sourcing/server";
import { MAX_INVITES, sendTeamInvitations } from "@/lib/staff_access/invitations";
import { adminClient } from "@/lib/supabase/admin";

// Emails people their invitation to a workspace ("project") or to one event's team ("event").
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(String))] : [];
  if (!["project", "event"].includes(body.kind) || !ids.length || ids.length > MAX_INVITES || !ids.every((id) => UUID_RE.test(id))) {
    return json({ error: "Invalid request." }, 400);
  }
  if (!adminClient()) return json({ error: "Email isn't set up on this server." }, 503);
  const session = await userClient(request);
  if (!session) return json({ error: "Sign in to continue." }, 401);
  if (!(await underLimit(adminClient(), `team-invite:${session.user.id}`, 30, 3600))) {
    return json({ error: "That's a lot of invitations. Try again in an hour." }, 429);
  }
  try {
    const { results, error, status } = await sendTeamInvitations({
      session,
      kind: body.kind,
      ids,
      message: String(body.message || "").trim().slice(0, 500),
      baseUrl: ownBaseUrl(request),
    });
    return error ? json({ error }, status) : json({ ok: true, results });
  } catch (e) {
    console.error("[team.invitations]", e);
    return json({ error: "Couldn't send the invitations. Please try again." }, 500);
  }
}
