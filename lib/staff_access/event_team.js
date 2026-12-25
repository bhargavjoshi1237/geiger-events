// What each role on an event's own team may do on that one event. events.event_role_permissions() holds the same list for
// the database; event_team.test.js fails when the two differ.
const SEE = ["events.events.view", "events.registrations.view"];

export const EVENT_ROLE_PERMISSIONS = {
  Owner: [...SEE, "events.guests.view", "events.orders.view", "events.analytics.view", "events.check_in.view", "events.event.edit", "events.event.publish", "events.event.delete"],
  Admin: [...SEE, "events.guests.view", "events.orders.view", "events.analytics.view", "events.check_in.view", "events.event.edit", "events.event.publish"],
  "Co-host": [...SEE, "events.guests.view", "events.event.edit"],
  "Check-in staff": [...SEE, "events.check_in.view"],
  Viewer: [...SEE, "events.orders.view", "events.analytics.view"],
};

export const INVITABLE_EVENT_ROLES = ["Admin", "Co-host", "Check-in staff", "Viewer"];

export const eventRoleAllows = (role, permission) => Boolean(EVENT_ROLE_PERMISSIONS[role]?.includes(permission));

// One line per role, for the invitation and the role menu.
export const EVENT_ROLE_SUMMARY = {
  Owner: "Can do everything on this event.",
  Admin: "Can edit and publish the event, see orders and registrations, check people in and manage its team.",
  "Co-host": "Can edit the event and see and manage its registrations.",
  "Check-in staff": "Can see registrations and check people in.",
  Viewer: "Can see the event, its registrations, orders and analytics.",
};

// Grants and roles in the shape @geiger/rbac reads, so the dashboard's own checks understand an event role.
export function eventTeamGrants(projectId, eventRoles) {
  const byRole = new Map();
  for (const [eventId, role] of Object.entries(eventRoles || {})) {
    if (!EVENT_ROLE_PERMISSIONS[role]) continue;
    byRole.set(role, [...(byRole.get(role) || []), eventId]);
  }
  const entries = [...byRole.entries()];
  return {
    roles: entries.map(([role]) => ({ id: `event-team:${role}`, projectId, key: `event_${role.toLowerCase().replace(/[^a-z]+/g, "_")}`, name: role, permissions: EVENT_ROLE_PERMISSIONS[role] })),
    grants: entries.map(([role, ids]) => ({ id: `event-team:${role}`, projectId, roleId: `event-team:${role}`, scope: { event: ids }, status: "active", deletedAt: null })),
  };
}
