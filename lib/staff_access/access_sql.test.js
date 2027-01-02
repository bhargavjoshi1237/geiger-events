import test, { after, before } from "node:test";
import assert from "node:assert/strict";

import { harnessPath, openHarness } from "../analytics/sql_harness.js";

const skip = harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests";
let h;
const roles = {};
before(async () => {
  if (skip) return;
  h = await openHarness();
  const role = async (key, permissions) => {
    roles[key] = (await h.one("insert into public.roles (project_id, key, name, permissions) values ($1, $2, $2, $3) returning id", [h.PROJECT, `t_${key}`, permissions])).id;
  };
  const view = ["events.events.view", "events.registrations.view"];
  await role("looks", view);
  await role("edits", [...view, "events.event.edit"]);
  await role("publishes", [...view, "events.event.publish"]);
  await role("deletes", [...view, "events.event.edit", "events.event.delete"]);
  await role("invites", [...view, "events.team.invite"]);
});
after(async () => { await h?.db.close(); });

const at = (sql, params) => h.db.query(sql, params);
// Gives someone one role in the project, and only that one.
async function give(user, key, scope = {}) {
  await at("delete from events.role_grants where project_id = $1 and user_id = $2", [h.PROJECT, user]);
  await at("insert into events.role_grants (project_id, user_id, role_id, status, scope) values ($1, $2, $3, 'active', $4)", [h.PROJECT, user, roles[key], JSON.stringify(scope)]);
}
const change = (user, id, set) => h.as(user, `update events.events set ${set} where id = $1 returning id`, [id]);
const sees = async (user) => (await h.as(user, "select id from events.events")).map((row) => row.id);
const why = (result) => result.error || "";

test("editing, publishing and deleting each need their own switch", { skip }, async () => {
  const id = await h.event({ status: "Draft" });
  const who = h.U.member;
  await give(who, "looks");
  assert.match(why(await change(who, id, "name = 'New'")), /can't edit/);
  await give(who, "edits");
  assert.equal((await change(who, id, "name = 'New'")).length, 1);
  assert.match(why(await change(who, id, "status = 'On Sale'")), /can't change who can see/);
  assert.match(why(await change(who, id, "deleted_at = now()")), /can't delete/);
  await give(who, "publishes");
  assert.match(why(await change(who, id, "name = 'Newer'")), /can't edit/);
  assert.equal((await change(who, id, "visibility = 'Private'")).length, 1);
  await give(who, "deletes");
  assert.equal((await change(who, id, "deleted_at = now()")).length, 1);
});

test("someone who may only publish can take a draft live", { skip }, async () => {
  const id = await h.event({ status: "Draft" });
  await give(h.U.member, "publishes");
  assert.equal(why(await change(h.U.member, id, "status = 'On Sale'")), "");
});

test("only a role that may publish can let a repeating event publish its own dates", { skip }, async () => {
  const id = await h.event();
  const rule = (publish) => h.call(h.U.member, "event_merge_meta", { p_id: id, p_patch: { recurring: { active: true, publish } } });
  await give(h.U.member, "edits");
  assert.equal((await rule(false)).recurring.active, true);
  assert.match(why(await rule(true)), /can't publish/);
});

test("a teammate limited to chosen events sees and changes only those", { skip }, async () => {
  const [mine, other] = [await h.event(), await h.event()];
  await give(h.U.member, "edits", { event: [mine] });
  const seen = await sees(h.U.member);
  assert.ok(seen.includes(mine) && !seen.includes(other));
  assert.equal((await change(h.U.member, mine, "name = 'Mine'")).length, 1);
  assert.deepEqual(await change(h.U.member, other, "name = 'Theirs'"), []);
  assert.match(why(await h.call(h.U.member, "event_merge_meta", { p_id: other, p_patch: { faq: [] } })), /denied/);
});

test("a co-host gets their event and nothing else, until they are taken off it", { skip }, async () => {
  const [mine, other] = [await h.event(), await h.event()];
  assert.deepEqual(await sees(h.U.outsider), []);
  const member = await h.one("insert into events.event_team_members (event_id, project_id, user_id, email, role, status) values ($1, $2, $3, 'outsider@example.test', 'Co-host', 'active') returning id", [mine, h.PROJECT, h.U.outsider]);
  assert.deepEqual(await sees(h.U.outsider), [mine]);
  assert.equal((await change(h.U.outsider, mine, "name = 'Ours'")).length, 1);
  assert.match(why(await change(h.U.outsider, mine, "status = 'Draft'")), /can't change who can see/);
  assert.deepEqual(await change(h.U.outsider, other, "name = 'Ours'"), []);
  await at("update events.event_team_members set deleted_at = now() where id = $1", [member.id]);
  assert.deepEqual(await sees(h.U.outsider), []);
});

test("suspending a teammate closes everything, and reactivating gives it back", { skip }, async () => {
  const id = await h.event();
  await give(h.U.member, "edits");
  await at("delete from events.project_members where project_id = $1 and user_id = $2", [h.PROJECT, h.U.member]);
  const member = (await h.one("insert into events.project_members (project_id, user_id, role_id, status, email) values ($1, $2, $3, 'active', 'member@example.test') returning id", [h.PROJECT, h.U.member, roles.edits])).id;
  const status = (value) => at("update events.project_members set status = $2 where id = $1", [member, value]);
  assert.ok((await sees(h.U.member)).includes(id));
  await status("suspended");
  assert.deepEqual(await sees(h.U.member), []);
  assert.deepEqual(await change(h.U.member, id, "name = 'Still here'"), []);
  assert.equal((await h.call(h.U.member, "my_project_access", { p_project: h.PROJECT })).blocked, true);
  await status("active");
  assert.ok((await sees(h.U.member)).includes(id));
  assert.equal((await change(h.U.member, id, "name = 'Back'")).length, 1);
});

test("an invited person from outside the organisation gets in with the role they were invited with", { skip }, async () => {
  const id = await h.event();
  await at("alter table auth.users add column if not exists email_confirmed_at timestamptz");
  await at("update auth.users set email_confirmed_at = now() where id = $1", [h.U.outsider]);
  await at("insert into events.project_members (project_id, email, role_id, status) values ($1, 'Outsider@Example.test', $2, 'invited')", [h.PROJECT, roles.edits]);
  assert.equal((await sees(h.U.outsider)).includes(id), false);
  assert.equal(await h.call(h.U.outsider, "claim_invitations"), 1);
  assert.ok((await sees(h.U.outsider)).includes(id));
  assert.equal((await change(h.U.outsider, id, "name = 'Welcome'")).length, 1);
  assert.match(why(await change(h.U.outsider, id, "deleted_at = now()")), /can't delete/);
});

test("an event stays in its project, and with the person who made it", { skip }, async () => {
  const id = await h.event({ created_by: h.U.owner });
  await at("delete from events.project_members where project_id = $1 and user_id = $2", [h.PROJECT, h.U.outsider]);
  await at("delete from events.role_grants where project_id = $1 and user_id = $2", [h.PROJECT, h.U.outsider]);
  await at("insert into events.event_team_members (event_id, project_id, user_id, email, role, status) values ($1, $2, $3, 'outsider@example.test', 'Co-host', 'active')", [id, h.PROJECT, h.U.outsider]);
  await give(h.U.member, "edits");
  for (const who of [h.U.outsider, h.U.member]) {
    const moved = await h.as(who, "update events.events set project_id = $2 where id = $1 returning id", [id, h.OTHER_PROJECT]);
    assert.ok(moved.error || moved.length === 0);
    await h.as(who, "update events.events set created_by = $2, name = 'Kept' where id = $1", [id, who]);
  }
  assert.deepEqual(await h.one("select project_id, created_by, name from events.events where id = $1", [id]), { project_id: h.PROJECT, created_by: h.U.owner, name: "Kept" });
});

test("a guest added through an event belongs to that event's project", { skip }, async () => {
  const id = await h.event();
  await give(h.U.member, "looks");
  await at("insert into events.event_team_members (event_id, project_id, user_id, email, role, status) values ($1, $2, $3, 'member@example.test', 'Co-host', 'active')", [id, h.PROJECT, h.U.member]);
  const add = (project) => h.as(h.U.member, "insert into events.registrations (event_id, project_id, name, status) values ($1, $2, 'Guest', 'Confirmed') returning id", [id, project]);
  assert.equal(why(await add(h.PROJECT)), "");
  assert.match(why(await add(h.OTHER_PROJECT)), /row-level security/);
});
