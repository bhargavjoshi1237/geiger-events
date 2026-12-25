import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";

import { harnessPath, openHarness } from "../analytics/sql_harness.js";

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
before(async () => { if (harnessPath) h = await openHarness(); });
after(async () => { await h?.db.close(); });

const hash = (token) => createHash("sha256").update(token).digest("hex");
const visit = (event, token, join = true) => h.call("service", "waiting_visit", { p_event: event, p_hash: hash(token), p_join: join });
const states = async (event, tokens) => {
  const out = {};
  for (const t of tokens) out[t] = (await visit(event, t, false)).state;
  return out;
};
// A date and time in the event's own zone, `minutes` from now.
const wall = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString().slice(0, 16);
const room = (settings = {}, event = {}) =>
  h.event({ timezone: "UTC", metadata: { tickets: [{ id: "t", name: "Standard", price: 10 }], waitingRoom: { enabled: true, atOnce: 2, minutes: 10, ...settings }, ...event.metadata }, ...(event.row || {}) });
const set = (event, assign, token) => h.db.query(`update events.waiting_visits set ${assign} where event_id = $1${token ? " and token_hash = $2" : ""}`, token ? [event, hash(token)] : [event]);
const startNow = (event) => h.db.query("update events.events set metadata = jsonb_set(metadata, '{waitingRoom,startsAt}', to_jsonb($2::text)) where id = $1", [event, wall(-1)]);

test("a sale without a waiting room lets everybody through", sql, async () => {
  const id = await h.event({ metadata: { tickets: [{ id: "t" }] } });
  assert.equal((await visit(id, "a")).state, "off");
  assert.equal(await h.call("service", "may_buy_now", { p_event: id, p_hash: hash("a") }), true);
  const rsvp = await h.event({ metadata: { waitingRoom: { enabled: true } } });
  assert.equal((await visit(rsvp, "a")).state, "off");
  assert.equal(await visit("00000000-0000-4000-8000-00000000dead", "a"), null);
});

test("the room opens before the sale, and nobody gets in until it starts", sql, async () => {
  const early = await room({ startsAt: wall(90), openMinutes: 30 });
  const before = await visit(early, "a");
  assert.equal(before.state, "early");
  assert.equal(new Date(before.startsAt) - new Date(before.opensAt), 30 * 60_000);
  const open = await room({ startsAt: wall(20), openMinutes: 30 });
  assert.equal((await visit(open, "a", false)).state, "new");
  assert.equal((await visit(open, "a")).state, "before");
  assert.equal(await h.call("service", "may_buy_now", { p_event: open, p_hash: hash("a") }), false);
});

test("whoever came before the start is drawn at random; later people queue behind them in order", sql, async () => {
  const id = await room({ startsAt: wall(20), atOnce: 1 });
  const early = Array.from({ length: 40 }, (_, i) => `early${i}`);
  for (const t of early) await visit(id, t);
  await set(id, "joined_at = now() - interval '10 minutes'");
  await startNow(id);
  await visit(id, "late1");
  await visit(id, "late2");
  const { rows } = await h.db.query("select token_hash, place::int from events.waiting_visits where event_id = $1 order by place", [id]);
  assert.deepEqual(rows.map((r) => r.place), Array.from({ length: 42 }, (_, i) => i + 1));
  assert.deepEqual(rows.slice(40).map((r) => r.token_hash), [hash("late1"), hash("late2")]);
  assert.notDeepEqual(rows.slice(0, 40).map((r) => r.token_hash), early.map(hash));
  assert.deepEqual([(await visit(id, "late2", false)).state, (await visit(id, "late2", false)).ahead], ["waiting", 40]);
});

test("a set number buy at once, and the next one enters when somebody is done", sql, async () => {
  const id = await room();
  for (const t of ["a", "b", "c", "d"]) await visit(id, t);
  assert.deepEqual(await states(id, ["a", "b", "c", "d"]), { a: "in", b: "in", c: "waiting", d: "waiting" });
  assert.equal((await visit(id, "d", false)).ahead, 1);
  const inside = await visit(id, "a", false);
  assert.equal(Math.round((new Date(inside.endsAt) - new Date(inside.now)) / 60_000), 10);

  await h.db.query("select events.end_waiting_visit($1, $2, 'bought')", [id, hash("a")]);
  assert.deepEqual(await states(id, ["c", "a", "d"]), { c: "in", a: "over", d: "waiting" });
  assert.equal(await h.call("service", "may_buy_now", { p_event: id, p_hash: hash("a") }), false);

  await set(id, "ends_at = now() - interval '1 second'", "b");
  assert.equal(await h.call("service", "may_buy_now", { p_event: id, p_hash: hash("b") }), false);
  assert.deepEqual(await states(id, ["d", "b"]), { d: "in", b: "over" });
  assert.equal((await visit(id, "b", false)).outcome, "timeout");
  // They were still paying when their time ran out.
  await h.db.query("select events.end_waiting_visit($1, $2, 'bought')", [id, hash("b")]);
  assert.equal((await visit(id, "b", false)).outcome, "bought");
});

test("somebody who walked away is passed over, and is first again when they come back", sql, async () => {
  const id = await room({ atOnce: 1 });
  for (const t of ["a", "gone", "c", "d"]) await visit(id, t);
  await set(id, "seen_at = now() - interval '5 minutes'", "gone");
  assert.equal((await visit(id, "c", false)).ahead, 0);
  await h.db.query("select events.end_waiting_visit($1, $2, 'left')", [id, hash("a")]);
  assert.equal((await visit(id, "c", false)).state, "in");
  assert.deepEqual([(await visit(id, "gone", false)).ahead, (await visit(id, "d", false)).ahead], [0, 1]);
  // A buyer whose page is closed gives their turn to the next one, but may still finish.
  await set(id, "seen_at = now() - interval '5 minutes'", "c");
  assert.equal((await visit(id, "gone", false)).state, "in");
  assert.equal(await h.call("service", "may_buy_now", { p_event: id, p_hash: hash("c") }), true);
});

test("the organiser can pause it and sees the numbers; nobody else can", sql, async () => {
  const id = await room({ atOnce: 1 });
  await visit(id, "a");
  for (const who of [h.U.outsider, null]) {
    assert.ok((await h.call(who, "waiting_overview", { p_event: id })).error);
    assert.ok((await h.call(who, "pause_waiting_room", { p_event: id, p_paused: true })).error);
    assert.ok((await h.call(who, "waiting_visit", { p_event: id, p_hash: hash("z"), p_join: true })).error);
    assert.ok((await h.as(who, "select * from events.waiting_visits")).error);
  }
  assert.equal(await h.call(h.U.owner, "pause_waiting_room", { p_event: id, p_paused: true }), true);
  await h.db.query("select events.end_waiting_visit($1, $2, 'bought')", [id, hash("a")]);
  const held = await visit(id, "b");
  assert.deepEqual([held.state, held.paused, held.ahead], ["waiting", true, 0]);
  assert.deepEqual(await h.call(h.U.owner, "waiting_overview", { p_event: id }), { waiting: 1, buying: 0, bought: 1, ranOut: 0, gaveUp: 0, paused: true });
  await h.call(h.U.owner, "pause_waiting_room", { p_event: id, p_paused: false });
  assert.equal((await visit(id, "b", false)).state, "in");
});

// hold_seats as a visitor's browser calls it, with the token of their turn in a header.
async function hold(event, seat, token, who = null) {
  await h.db.exec("begin");
  try {
    const role = who ? "authenticated" : "anon";
    await h.db.query("select set_config('request.jwt.claims', $1, true), set_config('request.headers', $2, true)", [JSON.stringify({ role, sub: who || undefined }), JSON.stringify(token ? { "x-line-token": token } : {})]);
    await h.db.exec(`set local role ${role}`);
    const { rows } = await h.db.query("select ok from events.hold_seats($1, array[$2]::uuid[], $3)", [event, seat, `hold-${token || who}`]);
    await h.db.exec("commit");
    return rows[0].ok;
  } catch (e) {
    await h.db.exec("rollback");
    return e.message;
  }
}

test("seats can only be held by a buyer whose turn it is, and by staff", sql, async () => {
  const map = (await h.one("insert into events.seat_maps (project_id, name) values ($1, 'Hall') returning id", [h.PROJECT])).id;
  const section = (await h.one("insert into events.seat_map_sections (seat_map_id, name, kind) values ($1, 'Stalls', 'seated') returning id", [map])).id;
  const seats = [];
  for (const n of [1, 2]) seats.push((await h.one("insert into events.seats (seat_map_id, section_id, row_label, seat_label) values ($1, $2, 'A', $3) returning id", [map, section, String(n)])).id);
  const id = await room({ atOnce: 1 }, { metadata: { seating: { seatMapId: map } } });
  await visit(id, "a");
  await visit(id, "b");
  assert.equal(await hold(id, seats[0], "a"), true);
  for (const token of ["b", "made-up", ""]) assert.equal(await hold(id, seats[1], token), "WAITING_LINE");
  assert.equal(await hold(id, seats[1], "", h.U.outsider), "WAITING_LINE");
  // Somebody swapping seats may hold them, but can't order with it, and takes nobody's turn.
  await h.db.query("select events.allow_seat_change($1, $2)", [id, hash("swap")]);
  assert.equal(await hold(id, seats[1], "swap"), true);
  assert.equal(await h.call("service", "may_buy_now", { p_event: id, p_hash: hash("swap") }), false);
  assert.equal((await h.call(h.U.owner, "waiting_overview", { p_event: id })).buying, 1);
  await h.db.query("delete from events.seat_holds where session_token = 'hold-swap'");
  assert.equal(await hold(id, seats[1], "", h.U.owner), true);
  const plain = await h.event({ metadata: { tickets: [{ id: "t" }], seating: { seatMapId: map } } });
  assert.equal(await hold(plain, seats[1], ""), true);
});

test("the event page hears of the room, but not how many are let in", sql, async () => {
  const id = await room({ startsAt: wall(60), message: "Have your card ready." });
  const page = await h.call(null, "public_event", { p_event_id: id });
  assert.deepEqual(Object.keys(page.metadata.waitingRoom).sort(), ["enabled", "message", "minutes", "openMinutes", "startsAt"]);
  const off = await room({ enabled: false });
  assert.equal((await h.call(null, "public_event", { p_event_id: off })).metadata.waitingRoom, undefined);
});

test("odd settings fall back, and a date that isn't one means no draw", sql, async () => {
  const id = await room({ startsAt: "2026-02-31T10:00", atOnce: "lots", minutes: 999 });
  const res = await visit(id, "a");
  assert.equal(res.state, "in");
  assert.equal(Math.round((new Date(res.endsAt) - new Date(res.now)) / 60_000), 30);
});
