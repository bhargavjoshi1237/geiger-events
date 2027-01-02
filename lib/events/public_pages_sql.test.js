import test, { after, before } from "node:test";
import assert from "node:assert/strict";

import { harnessPath, openHarness } from "../analytics/sql_harness.js";

const skip = harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests";
let h;
before(async () => { if (!skip) h = await openHarness(); });
after(async () => { await h?.db.close(); });

const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const series = async (settings, visibility = "Public") =>
  (await h.one(
    "insert into events.event_series (name, description, status, visibility, project_id, settings) values ('Supper club', 'Every month.', 'Active', $1, $2, $3) returning id",
    [visibility, h.PROJECT, JSON.stringify(settings)],
  )).id;
const page = (id) => h.call(null, "public_series", { p_series_id: id });

test("a series has a page only while its switch is on", { skip }, async () => {
  const id = await series({});
  assert.equal(await page(id), null);
  await h.db.query("update events.event_series set settings = jsonb_build_object('followPage', true) where id = $1", [id]);
  assert.deepEqual([(await page(id)).name, (await page(id)).listed], ["Supper club", true]);
  await h.db.query("update events.event_series set deleted_at = now() where id = $1", [id]);
  assert.equal(await page(id), null);
});

test("the page lists only its coming public events, soonest first", { skip }, async () => {
  const id = await series({ followPage: true });
  const add = (name, fields) => h.event({ name, series_id: id, event_date: day(20), ...fields });
  await add("Later", { event_date: day(40) });
  await add("Soon", { event_date: day(5), cover_url: "https://example.test/soon.jpg", organizer: "Kitchen" });
  await add("Under way", { event_date: day(-2), metadata: { endDate: day(3) } });
  await add("Typed wrong", { metadata: { endDate: "next week" } });
  await add("Past", { event_date: day(-3) });
  await add("Draft", { status: "Draft" });
  await add("Cancelled", { status: "Cancelled" });
  await add("Unlisted", { visibility: "Unlisted" });
  await add("Private", { visibility: "Private" });
  await add("Behind a password", { metadata: { access: { password: true, passwordValue: "x" } } });
  await h.event({ name: "Another project", series_id: id, event_date: day(6), project_id: h.OTHER_PROJECT });
  const found = await page(id);
  assert.deepEqual(found.events.map((e) => e.name), ["Under way", "Soon", "Typed wrong", "Later"]);
  assert.deepEqual([found.cover_url, found.organizer], ["https://example.test/soon.jpg", "Kitchen"]);
  assert.deepEqual(found.events[1].metadata, {});
});

test("an unlisted or private series keeps its page and stays out of search engines", { skip }, async () => {
  for (const visibility of ["Unlisted", "Private"]) assert.equal((await page(await series({ followPage: true }, visibility))).listed, false);
});

test("the Event Wall leaves out an event that was listed and then made unlisted", { skip }, async () => {
  const id = await h.event({ name: "Wall", is_listable: true, event_date: day(9) });
  const names = async () => (await h.call(null, "public_wall_events", { p_project_id: h.PROJECT })).map((e) => e.name);
  assert.ok((await names()).includes("Wall"));
  await h.db.query("update events.events set visibility = 'Unlisted' where id = $1", [id]);
  assert.ok(!(await names()).includes("Wall"));
});

test("a preview link shows the speakers the event's own page shows, and no access code", { skip }, async () => {
  const speaker = await h.one(
    "insert into events.conference_records (project_id, module, name, status, config) values ($1, 'speaker', 'Ana Ruiz', 'Confirmed', $2) returning id",
    [h.PROJECT, JSON.stringify({ title: "Chef", email: "a@example.test" })],
  );
  const id = await h.event({ status: "Draft", metadata: { speakerIds: [speaker.id], accessCodes: [{ code: "SECRET", ticketIds: [] }] } });
  const { token } = await h.call(h.U.owner, "share_event_page", { p_event: id });
  const shown = (await h.call(null, "shared_event_page", { p_token: token })).event;
  assert.deepEqual(shown.metadata.speakers.map((s) => [s.name, s.title, s.email]), [["Ana Ruiz", "Chef", undefined]]);
  assert.ok(!JSON.stringify(shown).includes("SECRET"));
});

test("a private event opens for an invited guest's pass and for nobody else", { skip }, async () => {
  const id = await h.event({ name: "Dinner", visibility: "Private" });
  const invite = await h.one("insert into events.event_invites (project_id, event_id, email) values ($1, $2, 'guest@example.test') returning id", [h.PROJECT, id]);
  assert.deepEqual(await h.call(null, "public_event", { p_event_id: id }), { id, locked: "private" });
  const gate = (args) => h.call("service", "event_page_gate", { p_event: id, ...args });
  assert.equal((await gate({})).via, null);
  const { via, fingerprint } = await gate({ p_invite: invite.id });
  assert.equal(via, "invited");
  await h.db.query(
    "insert into events.event_page_passes (token_hash, event_id, invite_id, fingerprint, expires_at) values (encode(sha256(convert_to('pass', 'utf8')), 'hex'), $1, $2, $3, now() + interval '1 hour')",
    [id, invite.id, fingerprint],
  );
  const visit = async (pass) => {
    await h.db.query("select set_config('request.headers', $1, false)", [JSON.stringify({ "x-event-pass": pass })]);
    const row = await h.call(null, "public_event", { p_event_id: id });
    await h.db.query("select set_config('request.headers', '', false)");
    return row.locked || row.name;
  };
  assert.deepEqual([await visit("pass"), await visit("guess")], ["Dinner", "private"]);
  await h.db.query("update events.event_invites set revoked_at = now() where id = $1", [invite.id]);
  assert.equal(await visit("pass"), "private");
});

test("a password opens its event, and changing it closes the page again", { skip }, async () => {
  const id = await h.event({ metadata: { access: { password: true, passwordValue: "plum" } } });
  const check = (p_password) => h.call("service", "check_event_password", { p_event: id, p_password });
  assert.deepEqual([await check("plum"), await check("pear"), await check("")], [true, false, false]);
  const print = async () => (await h.call("service", "event_page_gate", { p_event: id })).fingerprint;
  const first = await print();
  await h.db.query("update events.events set metadata = $2 where id = $1", [id, JSON.stringify({ access: { password: true, passwordValue: "pear" } })]);
  assert.notEqual(await print(), first);
  assert.deepEqual(await h.call(null, "public_event", { p_event_id: id }), { id, locked: "password" });
});
