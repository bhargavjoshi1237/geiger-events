import test, { after, before } from "node:test";
import assert from "node:assert/strict";

import { harnessPath, openHarness } from "../../analytics/sql_harness.js";

const skip = harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests";
let h;
before(async () => {
  if (skip) return;
  h = await openHarness();
  const at = (sql, params) => h.db.query(sql, params);
  // The member works on everything, the manager only looks, and the outsider helps with one event.
  const role = async (key, permissions) => (await h.one("insert into public.roles (project_id, key, name, permissions) values ($1, $2, $2, $3) returning id", [h.PROJECT, key, permissions])).id;
  const [edits, looks] = [await role("t_edits", ["events.events.view", "events.event.edit"]), await role("t_looks", ["events.events.view"])];
  await at("update events.role_grants set deleted_at = now() where project_id = $1", [h.PROJECT]).catch(() => null);
  const grant = (user, id, scope = {}) => at("insert into events.role_grants (project_id, user_id, role_id, status, scope) values ($1, $2, $3, 'active', $4)", [h.PROJECT, user, id, JSON.stringify(scope)]);
  await grant(h.U.member, edits);
  await grant(h.U.manager, looks);
});
after(async () => { await h?.db.close(); });

const add = (fields = {}) => h.event({ name: "Gala", ...fields });
const list = (who, event) => h.call(who, "event_version_list", { p_event: event });
const save = (who, event) => h.call(who, "save_event_version", { p_event: event, p_name: "Winter", p_patch: { columns: { name: "Winter Gala" } } });
const cohost = (event, role = "Co-host") => h.db.query("insert into events.event_team_members (event_id, project_id, user_id, email, role, status) values ($1, $2, $3, 'outsider@example.test', $4, 'active')", [event, h.PROJECT, h.U.outsider, role]);

test("whoever may edit the event can keep a version and schedule it; whoever may only look at it can read them", { skip }, async () => {
  const id = await add();
  const made = await save(h.U.member, id);
  assert.ok(made.id);
  assert.deepEqual(await save(h.U.manager, id), { missing: true });
  const seen = await list(h.U.manager, id);
  assert.equal(seen.versions.length, 1);
  const when = { p_version: made.id, p_seen: seen.mark, p_starts: "2099-01-01 10:00", p_ends: null };
  assert.deepEqual(await h.call(h.U.manager, "schedule_event_version", when), { missing: true });
  const schedule = await h.call(h.U.member, "schedule_event_version", when);
  assert.ok(schedule.id, JSON.stringify(schedule));
  assert.equal(await h.call(h.U.manager, "cancel_event_version_schedule", { p_schedule: schedule.id, p_state: "waiting" }), false);
  assert.equal(await h.call(h.U.member, "cancel_event_version_schedule", { p_schedule: schedule.id, p_state: "waiting" }), true);
});

test("a co-host works with the versions of their event and sees no other", { skip }, async () => {
  const [mine, other] = [await add(), await add()];
  assert.equal(await list(h.U.outsider, mine), null);
  await cohost(mine);
  assert.ok((await save(h.U.outsider, mine)).id);
  assert.equal((await list(h.U.outsider, mine)).versions.length, 1);
  assert.equal(await list(h.U.outsider, other), null);
  await save(h.U.member, other);
  const rows = await h.as(h.U.outsider, "select distinct event_id from events.event_versions");
  assert.deepEqual(rows.map((row) => row.event_id), [mine]);
});

test("a share link is made and stopped by people who can edit", { skip }, async () => {
  const id = await add();
  assert.deepEqual(await h.call(h.U.manager, "share_event_page", { p_event: id }), { missing: true });
  assert.ok((await h.call(h.U.member, "share_event_page", { p_event: id })).token);
  await h.as(h.U.manager, "delete from events.event_page_shares where event_id = $1", [id]);
  assert.equal(Number((await h.one("select count(*) as n from events.event_page_shares where event_id = $1", [id])).n), 1);
  await h.as(h.U.member, "delete from events.event_page_shares where event_id = $1", [id]);
  assert.equal(Number((await h.one("select count(*) as n from events.event_page_shares where event_id = $1", [id])).n), 0);
});

test("a repeat rule is not part of a version", { skip }, async () => {
  const id = await add({ metadata: { recurring: { active: true }, occurrence: { sourceId: "x", date: "2026-12-30" }, faq: [] } });
  const content = (await h.one("select events.version_content(e) as content from events.events e where id = $1", [id])).content;
  assert.deepEqual(content.metadata, { faq: [] });
});

test("a picture counts as used while another event or a version still shows it", { skip }, async () => {
  const path = "events/one/cover.png";
  const id = await add({ cover_url: `https://files.test/${path}` });
  const used = (who = h.U.member, event = id) => h.call(who, "event_file_in_use", { p_event: event, p_path: path });
  assert.equal(await used(), true);
  await h.as(h.U.member, "update events.events set cover_url = '' where id = $1", [id]);
  assert.equal(await used(), true, "its versions still hold it");
  await h.db.query("delete from events.event_versions where event_id = $1", [id]);
  assert.equal(await used(), false);
  const copy = await add({ cover_url: `https://files.test/${path}` });
  assert.equal(await used(), true, "another event shows it");
  await h.db.query("update events.events set deleted_at = now() where id = $1", [copy]);
  assert.equal(await used(), false);
  assert.equal(await used(h.U.outsider), true, "someone who can't edit never clears a file");
});
