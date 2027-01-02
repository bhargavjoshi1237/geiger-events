import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { defineRbacConfig } from "@geiger/rbac";
import { authorizeEventAction, authorizeProjectAction } from "../../staff_access/access.js";
import { ApiError } from "../../staff_access/errors.js";

// Test-only event storage: the few queries the assistant makes, and agent_save as the migration writes it.

export const PROJECT = "11111111-1111-4111-8111-111111111111";
export const EVENT = "22222222-2222-4222-8222-222222222222";
export const USER = "33333333-3333-4333-8333-333333333333";
export const SESSION = "44444444-4444-4444-8444-444444444444";
export const TURN = "55555555-5555-4555-8555-555555555555";

const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

// supabase-js style filters over rows, or over a promise of them.
export function select(rows) {
  let found = rows;
  let single = false;
  const query = {
    select: () => query,
    eq: (column, value) => ((found = found.filter((row) => row[column] === value)), query),
    is: (column, value) => ((found = found.filter((row) => (row[column] ?? null) === value)), query),
    in: (column, values) => ((found = found.filter((row) => values.includes(row[column]))), query),
    ilike: (column, pattern) => ((found = found.filter((row) => row[column].toLowerCase().includes(pattern.slice(1, -1).replace(/\\(.)/g, "$1").toLowerCase()))), query),
    order: (column, { ascending }) => ((found = found.toSorted((a, b) => String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1))), query),
    limit: (count) => ((found = found.slice(0, count)), query),
    maybeSingle: () => ((single = true), query),
    then: (resolve, reject) => Promise.resolve({ data: copy(single ? (found[0] ?? null) : found), error: null }).then(resolve, reject),
  };
  return query;
}

export function fakeEventDb(events, { beforeSave, records = {} } = {}) {
  const tables = { events: copy(events), agent_changes: [], versions: [], ticketing_records: [], conference_records: [], ...copy(records) };
  const missing = (value) => value ?? null;
  const differs = (seen, now) => Object.entries(seen || {}).some(([key, value]) => !isDeepStrictEqual(value, missing(now[key])));
  let clock = 0;

  function agentSave({ p_event, p_seen, p_next, p_change, p_undone = [] }) {
    const row = tables.events.find((item) => item.id === p_event && !item.deleted_at);
    if (!row) return { data: { missing: true } };
    if (differs(p_seen.columns, row) || differs(p_seen.metadata, row.metadata)) return { data: { conflict: true } };
    if (p_change && tables.agent_changes.some((item) => item.event_id === p_event && item.session_id === p_change.session_id && item.call_id === p_change.call_id)) return { data: null, error: { code: "23505" } };
    Object.assign(row, p_next.columns);
    for (const [key, value] of Object.entries(p_next.metadata)) {
      if (value === null) delete row.metadata[key];
      else row.metadata[key] = value;
    }
    const change = p_change && { id: randomUUID(), event_id: p_event, project_id: row.project_id, user_id: USER, undone_at: null, created_at: new Date(1_800_000_000_000 + (clock += 1000)).toISOString(), ...p_change };
    if (change) tables.agent_changes.push(change);
    for (const item of tables.agent_changes) if (p_undone.includes(item.id)) item.undone_at = "2026-12-30T12:00:00Z";
    return { data: { row, change: change || null } };
  }

  return {
    tables,
    from: (table) => select(tables[table]),
    async rpc(name, args) {
      if (name === "save_event_version") {
        tables.versions.push({ name: args.p_name, ...copy(args.p_patch) });
        return { data: { id: `v${tables.versions.length}`, number: tables.versions.length }, error: null };
      }
      if (name !== "agent_save") return { data: null, error: { code: "PGRST202", message: `no ${name}` } };
      beforeSave?.(tables);
      return copy({ error: null, ...agentSave(copy(args)) });
    },
  };
}

const RBAC = defineRbacConfig({
  product: "events",
  permissions: [
    { key: "events.events.view", label: "View events", scopeBy: "event" },
    { key: "events.event.edit", label: "Edit events", scopeBy: "event" },
  ],
  systemRoles: [],
});

// Geiger Dash's answer to who a conversation belongs to: SESSION is the person's own.
export const fakeAdmin = () => ({ schema: () => ({ rpc: async (_name, args) => ({ data: args.p_session === SESSION, error: null }) }) });

// The app's own access check over a made-up role.
export function fakeAccess(db, { permissions = ["events.events.view", "events.event.edit"], member = true, scope = {} } = {}) {
  const boundary = {
    config: RBAC,
    loadEvent: async (id) => db.tables.events.find((row) => row.id === id) || null,
    isProjectMember: async (projectId) => member && projectId === PROJECT,
    loadRoles: async () => [{ id: "r", project_id: PROJECT, key: "r", name: "Role", permissions }],
    loadGrants: async () => [{ id: "g", project_id: PROJECT, user_id: USER, role_id: "r", scope, status: "active" }],
  };
  const principal = { kind: "staff", id: USER };
  return {
    admin: fakeAdmin,
    async forEvent(ctx, eventId, permission, { also = [] } = {}) {
      const auth = await authorizeEventAction(principal, eventId, permission, boundary, { also });
      return { projectId: auth.projectId, eventId, allowed: auth.allowed, db, principal };
    },
    async member(ctx, projectId) {
      if (!projectId || !(await boundary.isProjectMember(projectId))) throw new ApiError("not_found", 404, "Project not found.");
    },
    async forProject(ctx, projectId, permission) {
      await authorizeProjectAction(principal, projectId, permission, boundary);
      return { projectId, db, principal };
    },
  };
}
