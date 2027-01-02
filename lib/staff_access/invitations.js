import { sendNotificationEmail } from "@/lib/email/notifications";
import { mapLimit } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

import { teamInvitationEmail } from "./invitation_email.js";

export const MAX_INVITES = 50;
const RESEND_AFTER_MS = 5 * 60_000;
const TABLES = {
  project: { table: "project_members", columns: "id,project_id,email,name,role_id,metadata,user_id" },
  event: { table: "event_team_members", columns: "id,project_id,event_id,email,name,role,metadata,user_id" },
};

async function read(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

const mayInvite = async (sb, kind, row) =>
  (await read(
    kind === "event" ? sb.rpc("can_manage_event_team", { p_event: row.event_id }) : sb.rpc("rbac_allows", { p_permission: "events.team.invite", p_project: row.project_id }),
    "invite permission",
  )) === true;

// Emails people already added to a workspace or an event's team. The caller names rows only; addresses, roles and links are read here.
// Returns one result per id: "sent", "off" (the email is switched off), "recent", "joined", "no_email", "failed" or "missing".
export async function sendTeamInvitations({ session, kind, ids, message = "", baseUrl }) {
  const spec = TABLES[kind];
  const db = adminClient();
  const rows = await read(session.sb.from(spec.table).select(spec.columns).in("id", ids).is("deleted_at", null), spec.table);
  const scopes = new Map();
  for (const row of rows) {
    const key = row.event_id || row.project_id;
    if (!scopes.has(key)) scopes.set(key, await mayInvite(session.sb, kind, row));
  }
  if (rows.some((row) => !scopes.get(row.event_id || row.project_id))) return { error: "Your role can't invite people here.", status: 403 };

  const projectIds = [...new Set(rows.map((r) => r.project_id))];
  const eventIds = [...new Set(rows.map((r) => r.event_id).filter(Boolean))];
  const roleIds = [...new Set(rows.map((r) => r.role_id).filter(Boolean))];
  const [projects, events, roles] = await Promise.all([
    projectIds.length ? read(db.schema("public").from("projects").select("id,name").in("id", projectIds), "projects") : [],
    eventIds.length ? read(db.from("events").select("id,name,organizer").in("id", eventIds), "events") : [],
    roleIds.length ? read(db.schema("public").from("roles").select("id,name").in("id", roleIds), "roles") : [],
  ]);
  const by = (list) => new Map(list.map((item) => [item.id, item]));
  const [projectById, eventById, roleById] = [by(projects), by(events), by(roles)];
  const from = session.user.user_metadata?.full_name || session.user.user_metadata?.name || session.user.email || "";

  const outcomes = await mapLimit(rows, 4, async (row) => {
    // Someone with an account already has their place; on an event team they still hear about it once.
    if (row.user_id && (kind === "project" || row.metadata?.emailSentAt)) return [row.id, "joined"];
    if (!row.email) return [row.id, "no_email"];
    const last = Date.parse(row.metadata?.emailSentAt || "");
    if (Number.isFinite(last) && Date.now() - last < RESEND_AFTER_MS) return [row.id, "recent"];
    const note = message || row.metadata?.message || "";
    const path = kind === "event" ? `/project/${row.project_id}/allevents?event=${row.event_id}` : `/project/${row.project_id}`;
    const mail = teamInvitationEmail({
      kind,
      workspace: projectById.get(row.project_id)?.name,
      eventName: eventById.get(row.event_id)?.name,
      role: kind === "event" ? row.role : roleById.get(row.role_id)?.name,
      name: row.name,
      from,
      email: row.email,
      message: note,
      url: `${baseUrl}${path}`,
    });
    const sent = await sendNotificationEmail({
      projectId: row.project_id,
      notification: "team_invite",
      template: "events.team_invite",
      to: row.email,
      ...mail,
      idempotencyKey: `team-invite:${row.id}:${Math.floor(Date.now() / RESEND_AFTER_MS)}`,
    });
    if (!sent.ok) return [row.id, sent.skipped ? "off" : "failed"];
    const metadata = { ...row.metadata, emailSentAt: new Date().toISOString(), ...(note ? { message: note } : {}) };
    const { error } = await db.from(spec.table).update({ metadata }).eq("id", row.id);
    if (error) console.error("[team.invitations] record", error.message);
    return [row.id, "sent"];
  });
  const results = Object.fromEntries(ids.map((id) => [id, "missing"]));
  for (const [id, outcome] of outcomes) results[id] = outcome;
  return { results };
}
