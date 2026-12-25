import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { harnessPath, openDoor } from "./door_harness.js";
import { guestCode, selfAnswer, selfRefusal } from "./self_checkin.js";

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
before(async () => {
  if (harnessPath) h = await openDoor();
});
after(async () => {
  await h?.db.close();
});

const NOON = "2026-12-30T12:00:00Z";
const OPEN = { metadata: { checkin: { selfCheckin: true } } };
const check = (event, args) => h.call("service", "self_checkin", { p_event: event, p_ticket: null, p_now: NOON, ...args });

test("a guest's code is a full ticket id or the 8 characters printed on it", () => {
  assert.deepEqual(guestCode("https://x.test/t/3F2B9C1E-0000-4000-8000-000000000001"), { ticket: "3f2b9c1e-0000-4000-8000-000000000001" });
  assert.deepEqual(guestCode(" 3f2b-9c1e "), { number: "3F2B9C1E" });
  assert.equal(guestCode("https://example.test/menu"), null);
});

test("the phone gets only what it needs to show", () => {
  assert.deepEqual(selfAnswer({ ok: true, name: "Ana", party: 2, paymentDue: true, id: "secret", occupancy: 4, seats: [] }), { ok: true, already: false, paymentDue: true, name: "Ana", party: 2, seats: [] });
  assert.equal(selfAnswer({ ok: false, already: true, reason: "inside", name: "Ana" }).already, true);
  assert.deepEqual(selfAnswer({ ok: false, already: true, reason: "no_reentry", name: "Ana" }), { ok: false, reason: "no_reentry" });
  assert.deepEqual(selfAnswer({ ok: false, capacity: true, name: "Ana" }), { ok: false, reason: "capacity" });
  assert.equal(selfAnswer(null).reason, "failed");
  assert.equal(selfRefusal("who knows"), selfRefusal("failed"));
});

test("it is off until the project and the event both turn it on", sql, async () => {
  await h.settings({});
  const id = await h.event(OPEN);
  const order = await h.order({ event_id: id });
  assert.equal((await check(id, { p_ticket: order })).reason, "self_off");
  await h.settings({ selfCheckin: { enabled: true } });
  const other = await h.event();
  assert.equal((await check(other, { p_ticket: await h.order({ event_id: other }) })).reason, "self_off");
  const seen = await check(id, { p_ticket: order });
  assert.deepEqual([seen.ok, seen.name, seen.seats], [true, "Ana", []]);
  assert.equal((await check(id, { p_ticket: order })).already, true);
  assert.equal((await h.one("select method from events.checkin_attendance where order_id = $1", [order])).method, "self");
});

test("only the server can call it", sql, async () => {
  const id = await h.event(OPEN);
  for (const who of [null, h.U.outsider, h.U.owner]) assert.match((await h.call(who, "self_checkin", { p_event: id, p_ticket: null })).error, /permission denied/);
});

test("it opens on the event's day in the event's own time zone and closes the morning after the last", sql, async () => {
  await h.settings({ selfCheckin: { enabled: true } });
  const day = (event, at) => h.call("service", "door_day", { p_event: event, p_now: at });
  const tokyo = await h.event({ timezone: "Asia/Tokyo", event_date: "2026-12-30" });
  assert.equal(await day(tokyo, "2026-12-29T14:59:00Z"), "early");
  assert.equal(await day(tokyo, "2026-12-29T15:00:00Z"), "open");
  assert.equal(await day(tokyo, "2026-12-30T20:59:00Z"), "open");
  assert.equal(await day(tokyo, "2026-12-30T21:00:00Z"), "over");
  const long = await h.event({ timezone: "Europe/London", metadata: { location: { ends: "2027-01-02T23:00" } } });
  assert.equal(await day(long, "2027-01-03T05:59:00Z"), "open");
  assert.equal(await day(long, "2027-01-03T06:00:00Z"), "over");
  assert.equal(await day(await h.event({ metadata: { endDate: "2026-02-31" } }), NOON), "open", "a date that doesn't exist is no reason to fail");
  assert.equal(await day(await h.event({ event_date: null }), NOON), "open");
});

test("a typed number needs the booking email, and only when a QR code isn't required", sql, async () => {
  const id = await h.event(OPEN);
  const order = await h.order({ event_id: id, buyer_email: "Lee@example.test" });
  const number = order.slice(0, 8);
  await h.settings({ selfCheckin: { enabled: true } });
  assert.equal((await check(id, { p_number: number, p_email: "lee@example.test" })).reason, "code_needed");
  await h.settings({ selfCheckin: { enabled: true, requireQr: false } });
  assert.equal((await check(id, { p_number: number, p_email: "else@example.test" })).reason, "no_match");
  assert.equal((await check(id, { p_number: number, p_email: "" })).reason, "no_match");
  assert.equal((await check(id, { p_number: number, p_email: " LEE@example.test" })).ok, true);
});

test("cancelled, passed-on, unknown and other events' tickets are refused", sql, async () => {
  await h.settings({ selfCheckin: { enabled: true } });
  const id = await h.event(OPEN);
  const elsewhere = await h.event(OPEN);
  const cancelled = await h.order({ event_id: id, status: "cancelled", cancelled_at: NOON });
  const passed = await h.order({ event_id: id });
  await h.moved(id, passed);
  assert.equal((await check(id, { p_ticket: cancelled })).reason, "cancelled");
  assert.equal((await check(id, { p_ticket: passed })).reason, "transferred");
  assert.equal((await check(id, { p_ticket: await h.order({ event_id: elsewhere }) })).reason, "not_found");
  assert.equal((await check(id, { p_ticket: await h.guest(id, { status: "Waitlisted" }) })).reason, "waitlisted");
});

test("an event that checks ID sends guests to staff", sql, async () => {
  await h.settings({ selfCheckin: { enabled: true } });
  const id = await h.event(OPEN);
  const order = await h.order({ event_id: id });
  const rule = (await h.one("insert into events.ticketing_records (project_id, module, kind, name, active, config) values ($1, 'resale_rule', 'rule', 'Strict', true, $2) returning id", [h.PROJECT, JSON.stringify({ isDefault: true, identityCheck: true })])).id;
  assert.equal((await check(id, { p_ticket: order })).reason, "check_id");
  await h.db.query("update events.ticketing_records set active = false where id = $1", [rule]);
  assert.equal((await check(id, { p_ticket: order })).ok, true);
});

test("a full venue stops self check-in too", sql, async () => {
  await h.settings({ selfCheckin: { enabled: true } });
  const id = await h.event(OPEN);
  await h.db.query("insert into events.checkin_capacity (project_id, event_id, zone_key, zone_name, hard_cap) values ($1, $2, '', '', 1)", [h.PROJECT, id]);
  assert.equal((await check(id, { p_ticket: await h.order({ event_id: id, buyer_email: "one@example.test" }) })).ok, true);
  assert.deepEqual(selfAnswer(await check(id, { p_ticket: await h.order({ event_id: id, buyer_email: "two@example.test" }) })), { ok: false, reason: "capacity" });
});
