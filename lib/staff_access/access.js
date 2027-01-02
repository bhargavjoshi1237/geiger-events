import { evaluateAll } from "@geiger/rbac";
import { ApiError } from "./errors.js";
import { adminClient } from "../supabase/admin.js";
import { eventRoleAllows } from "./event_team.js";

function requireData(result) {
  if (result.error) throw new ApiError("service_unavailable", 503, "This service is unavailable.");
  return result.data;
}

export async function staffBoundary() {
  const db = adminClient();
  if (!db) throw new ApiError("service_unavailable", 503, "This service is unavailable.");
  const { default: config } = await import("@/geiger-rbac.config");
  return {
    config,
    async loadEvent(eventId) {
      return requireData(await db.from("events").select("id,project_id").eq("id", eventId).maybeSingle());
    },
    // Organisation members, the owner of a personal project and accepted invitations, minus anyone suspended or removed.
    async isProjectMember(projectId, userId) {
      return requireData(await db.rpc("project_member_access", { p_project: projectId, p_user: userId })) === true;
    },
    // Their role on this event's own team, for co-hosts who aren't on the project.
    async loadEventRole(eventId, userId) {
      return requireData(await db.rpc("event_team_role_for", { p_event: eventId, p_user: userId })) || null;
    },
    async loadRoles(projectId) {
      return requireData(await db.schema("public").from("roles")
        .select("id,project_id,key,name,permissions")
        .eq("project_id", projectId).is("deleted_at", null));
    },
    async loadGrants(projectId, userId) {
      return requireData(await db.from("role_grants")
        .select("id,project_id,user_id,role_id,scope,status,deleted_at")
        .eq("project_id", projectId).eq("user_id", userId).is("deleted_at", null));
    },
  };
}

function forbidden() {
  throw new ApiError("forbidden", 403, "You don't have permission to do that.");
}

// Which of these keys the person's project roles allow.
async function decideForProject(source, principal, projectId, keys, target = {}) {
  const [roleRows, grantRows] = await Promise.all([
    source.loadRoles(projectId), source.loadGrants(projectId, principal.id),
  ]);
  const { roles, grants } = evaluationInput(projectId, principal.id, roleRows, grantRows);
  const decisions = evaluateAll(keys, {
    config: source.config, roles, grants, actorId: principal.id, ...target,
  });
  return Object.fromEntries(Object.entries(decisions).map(([key, decision]) => [key, decision.allowed]));
}

// Shapes role/grant rows the way @geiger/rbac expects, dropping grants that point at another project's roles.
export function evaluationInput(projectId, principalId, roleRows, grantRows) {
  const roles = roleRows.map((row) => ({ ...row, projectId: row.project_id ?? row.projectId }));
  const roleIds = new Set(roles.filter((row) => row.projectId === projectId).map((row) => row.id));
  const grants = grantRows.filter((row) =>
    (row.project_id ?? row.projectId) === projectId &&
    (row.user_id ?? row.userId) === principalId && roleIds.has(row.role_id ?? row.roleId),
  ).map((row) => ({
    id: row.id, roleId: row.role_id ?? row.roleId, scope: row.scope,
    status: row.status, deletedAt: row.deleted_at ?? row.deletedAt,
  }));
  return { roles, grants };
}

export async function authorizeEventAction(principal, eventId, action, boundary = null, { also = [] } = {}) {
  if (principal?.kind !== "staff" || !principal.id) {
    throw new ApiError("unauthenticated", 401, "Sign in to continue.");
  }
  const source = boundary ?? await staffBoundary();
  const event = await source.loadEvent(eventId);
  if (!event?.project_id) throw new ApiError("not_found", 404, "Event not found.");
  const [member, eventRole] = await Promise.all([
    source.isProjectMember(event.project_id, principal.id),
    source.loadEventRole ? source.loadEventRole(eventId, principal.id) : null,
  ]);
  if (!member && !eventRole) throw new ApiError("not_found", 404, "Event not found.");
  const keys = [action, ...also];
  const byProject = member ? await decideForProject(source, principal, event.project_id, keys, {
    resource: { ...event, eventId }, scopeId: eventId,
  }) : {};
  const allowed = Object.fromEntries(keys.map((key) => [key, Boolean(byProject[key]) || eventRoleAllows(eventRole, key)]));
  if (!allowed[action]) forbidden();
  return { projectId: event.project_id, eventId, principal, permission: action, allowed };
}

// Project-level actions (listing, creating); a grant scoped to specific events doesn't satisfy them.
export async function authorizeProjectAction(principal, projectId, action, boundary = null) {
  if (principal?.kind !== "staff" || !principal.id) {
    throw new ApiError("unauthenticated", 401, "Sign in to continue.");
  }
  const source = boundary ?? await staffBoundary();
  if (!projectId || !await source.isProjectMember(projectId, principal.id)) {
    throw new ApiError("not_found", 404, "Project not found.");
  }
  const allowed = await decideForProject(source, principal, projectId, [action]);
  if (!allowed[action]) forbidden();
  return { projectId, principal, permission: action };
}
