import { evaluateAll } from "@geiger/rbac";

import { authorizeEventAction, evaluationInput } from "../staff_access/access.js";
import { ApiError } from "../staff_access/errors.js";
import { eventRoleAllows } from "../staff_access/event_team.js";
import { requireId } from "./ids.js";
import { eventDetails } from "./event_fields.js";
import { toControlEvent } from "./events.js";

// The Control tools and actions and the permission each needs; the app only offers what its key grants, the server re-checks.
export const CONTROL_CAPABILITIES = {
  events: "events.events.view",
  checkIn: "events.check_in.view",
  guests: "events.guests.view",
  orders: "events.orders.view",
  analytics: "events.analytics.view",
  workspace: "events.workspace.view",
  inbox: "events.community.view",
  edit: "events.event.edit",
  publish: "events.event.publish",
  delete: "events.event.delete",
  refund: "events.order.refund",
};

const KEYS = Object.values(CONTROL_CAPABILITIES);

// Without an event to check, a grant scoped to some events still means "this tool exists for you here";
// a grant whose condition needs the record (refund needs the order) is decided when the action names one.
export function capabilityMap(decisions, { scoped = true } = {}) {
  return Object.fromEntries(
    Object.entries(CONTROL_CAPABILITIES).map(([name, key]) => {
      const decision = decisions[key];
      return [name, decision.allowed || decision.code === "missing_resource" || (scoped && decision.code === "missing_scope_target")];
    }),
  );
}

// What someone gets from an event's own team, where they aren't on the project.
const eventRoleMap = (roles) => Object.fromEntries(Object.entries(CONTROL_CAPABILITIES).map(([name, key]) => [name, roles.some((role) => eventRoleAllows(role, key))]));

const orMaps = (a, b) => Object.fromEntries(Object.keys(a).map((name) => [name, a[name] || b[name]]));

async function grantsFor(project, principal, boundary, ensureMembership) {
  const [roleRows, firstGrants] = await Promise.all([
    boundary.loadRoles(project.id),
    boundary.loadGrants(project.id, principal.id),
  ]);
  let grantRows = firstGrants;
  // The dashboard mints a first grant on first visit; do the same, but only for users with no grant ever (the RPC returns null otherwise).
  if (grantRows.length === 0) {
    const minted = await ensureMembership(project.id);
    if (minted) grantRows = await boundary.loadGrants(project.id, principal.id);
  }
  return evaluationInput(project.id, principal.id, roleRows, grantRows);
}

function roleOf(roles, grants) {
  const active = grants.find((g) => g.status === "active" && !g.deletedAt);
  const role = active ? roles.find((r) => r.id === active.roleId) : null;
  return role ? { key: role.key, name: role.name } : null;
}

export async function loadControlProfile({ principal, boundary, ensureMembership }) {
  if (principal?.kind !== "staff" || !principal.id) throw new ApiError("unauthenticated", 401, "Sign in to continue.");
  const projects = await boundary.listProjects(principal.id);
  return {
    projects: await Promise.all(
      projects.map(async (project) => {
        const shown = { id: project.id, name: project.name, organizationName: project.organizationName };
        const eventRoles = project.eventRoles || [];
        if (project.member === false) {
          return { ...shown, role: { key: "event_team", name: eventRoles[0] }, can: { ...eventRoleMap(eventRoles), create: false } };
        }
        const { roles, grants } = await grantsFor(project, principal, boundary, ensureMembership);
        const decisions = evaluateAll(KEYS, { config: boundary.config, roles, grants, actorId: principal.id });
        return {
          ...shown,
          role: roleOf(roles, grants),
          can: { ...orMaps(capabilityMap(decisions), eventRoleMap(eventRoles)), create: decisions[CONTROL_CAPABILITIES.edit].allowed },
        };
      }),
    ),
  };
}

export async function loadControlEvent({ principal, eventId, boundary, now = new Date() }) {
  requireId(eventId);
  const { projectId } = await authorizeEventAction(principal, eventId, CONTROL_CAPABILITIES.events, boundary);
  const [row, eventRole, roleRows, grantRows] = await Promise.all([
    boundary.loadEventRow(eventId),
    boundary.loadEventRole ? boundary.loadEventRole(eventId, principal.id) : null,
    boundary.loadRoles(projectId),
    boundary.loadGrants(projectId, principal.id),
  ]);
  if (!row) throw new ApiError("not_found", 404, "Event not found.");
  const { roles, grants } = evaluationInput(projectId, principal.id, roleRows, grantRows);
  const decisions = evaluateAll(KEYS, { config: boundary.config, roles, grants, actorId: principal.id, scopeId: eventId });
  return { event: toControlEvent(row, now), details: eventDetails(row), projectId, can: orMaps(capabilityMap(decisions, { scoped: false }), eventRoleMap(eventRole ? [eventRole] : [])) };
}
