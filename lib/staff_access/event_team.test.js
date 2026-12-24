import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { can, defineRbacConfig } from "@geiger/rbac";

import { EVENT_ROLE_PERMISSIONS, EVENT_ROLE_SUMMARY, eventRoleAllows, eventTeamGrants } from "./event_team.js";

const MIGRATIONS = new URL("../../supabase/migrations/", import.meta.url);

test("the database grants each event role exactly what the app does", () => {
  const sql = readdirSync(MIGRATIONS).sort().map((name) => readFileSync(new URL(name, MIGRATIONS), "utf8").split(/^-- @down/m)[0]);
  const body = sql.filter((text) => text.includes("function events.event_role_permissions(")).at(-1).split("function events.event_role_permissions(")[1].split("$$;")[0];
  const inSql = Object.fromEntries([...body.matchAll(/when '([^']+)' then array\[([^\]]+)\]/g)].map(([, role, keys]) => [role, keys.match(/[a-z_.]+/g).sort()]));
  assert.deepEqual(inSql, Object.fromEntries(Object.entries(EVENT_ROLE_PERMISSIONS).map(([role, keys]) => [role, [...keys].sort()])));
});

test("only the event's owner can delete it, and nobody gets the workspace or billing", () => {
  assert.deepEqual(Object.keys(EVENT_ROLE_PERMISSIONS).filter((role) => eventRoleAllows(role, "events.event.delete")), ["Owner"]);
  for (const role of Object.keys(EVENT_ROLE_PERMISSIONS)) {
    assert.ok(EVENT_ROLE_SUMMARY[role]);
    for (const key of ["events.billing.manage", "events.settings.manage", "events.team.assign", "events.order.refund"]) assert.equal(eventRoleAllows(role, key), false);
  }
});

test("the dashboard's checks read an event role as access to that event only", () => {
  const config = defineRbacConfig({ product: "events", permissions: [
    { key: "events.event.edit", label: "Edit", scopeBy: "event" }, { key: "events.events.view", label: "Events" }, { key: "events.settings.view", label: "Settings" },
  ] });
  const options = { config, ...eventTeamGrants("p1", { e1: "Co-host", e2: "Viewer" }) };
  assert.equal(can("events.events.view", options), true);
  assert.equal(can("events.settings.view", options), false);
  assert.equal(can("events.event.edit", { ...options, scopeId: "e1" }), true);
  assert.equal(can("events.event.edit", { ...options, scopeId: "e2" }), false);
  assert.equal(can("events.event.edit", options), false);
});
