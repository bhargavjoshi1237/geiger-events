import { createClient } from "@supabase/supabase-js";

import { adminClient } from "../supabase/admin.js";
import { EVENT_DETAIL_COLUMNS } from "./event_fields.js";
import { ApiError } from "../staff_access/errors.js";
import { staffBoundary } from "../staff_access/access.js";

const EVENT_COLUMNS = "id,name,status,event_date,event_time,venue,city,timezone,capacity,sold,cover_url";

// UTC today minus one day, so an event dated "today" in a timezone behind UTC is never cut.
export function eventCutoff(now = new Date()) {
  return new Date(now.getTime() - 86400000).toISOString().slice(0, 10);
}

function requireData(result) {
  if (result.error) throw new ApiError("service_unavailable", 503, "Control is unavailable.");
  return result.data;
}

// Service-role reads for Control, layered on the staff boundary (rbac config, membership, roles, grants).
export async function controlBoundary() {
  const base = await staffBoundary();
  const db = adminClient();
  if (!db) throw new ApiError("service_unavailable", 503, "Control is unavailable.");
  return {
    ...base,
    // Projects the person is on, plus the ones where they only help with an event (`roles` holds those event roles).
    async listProjects(userId) {
      const rows = requireData(await db.rpc("staff_projects_for", { p_user: userId }));
      return (rows || []).map((p) => ({ id: p.id, name: p.name, organizationName: p.organization_name || null, member: p.member === true, eventRoles: p.roles || [] }));
    },
    // Current/upcoming first (so a large project never hides today), plus a few past events for arrangeEvents.
    // Pass the person's own client to leave out events their role or event team doesn't cover.
    async listEvents(projectId, now = new Date(), reader = db) {
      const cutoff = eventCutoff(now);
      const base = () => reader.from("events").select(EVENT_COLUMNS).eq("project_id", projectId).is("deleted_at", null);
      const [current, past, drafts] = await Promise.all([
        base().or(`event_date.gte.${cutoff},event_date.is.null`).order("event_date", { ascending: true, nullsFirst: false }).limit(200),
        base().lt("event_date", cutoff).neq("status", "Draft").order("event_date", { ascending: false }).limit(11),
        base().lt("event_date", cutoff).eq("status", "Draft").order("event_date", { ascending: false }).limit(50),
      ]);
      return [...requireData(current), ...requireData(past), ...requireData(drafts)];
    },
    async loadEventRow(eventId) {
      return requireData(await db.from("events").select(EVENT_DETAIL_COLUMNS).eq("id", eventId).is("deleted_at", null).maybeSingle());
    },
  };
}

// A client acting as the signed-in user, so RLS and each RPC's own access check apply exactly as on the dashboard.
export function userDb(accessToken) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !accessToken) throw new ApiError("service_unavailable", 503, "Control is unavailable.");
  return createClient(url, key, {
    db: { schema: "events" },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function ensureMembership(accessToken, projectId) {
  let client;
  try {
    client = userDb(accessToken);
  } catch {
    return null;
  }
  const { data, error } = await client.rpc("rbac_ensure_membership", { p_project_id: projectId });
  if (error) {
    console.error("[control.ensureMembership]", error.message);
    return null;
  }
  return data ?? null;
}
