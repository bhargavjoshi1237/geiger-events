import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { harnessPath, openHarness } from "../analytics/sql_harness.js";

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
let map;
let section;
before(async () => {
  if (!harnessPath) return;
  h = await openHarness();
  map = (await h.one("insert into events.seat_maps (project_id, name) values ($1, 'Arena') returning id", [h.PROJECT])).id;
  section = (await h.one("insert into events.seat_map_sections (seat_map_id, name) values ($1, 'A') returning id", [map])).id;
});
after(async () => { await h?.db.close(); });

const list = (ids) => `{${ids.join(",")}}`;
let n = 0;
const chair = async () => (await h.one("insert into events.seats (seat_map_id, section_id, row_label, seat_label) values ($1, $2, 'A', $3) returning id", [map, section, String((n += 1))])).id;
const game = () => h.event({ metadata: { tickets: [{ id: "std", name: "Standard", price: 50, qty: 10 }], seating: { seatMapId: map, sectionTiers: { [section]: "std" } } } });
const games = async (count) => {
  const ids = [];
  for (let i = 0; i < count; i += 1) ids.push(await game());
  return ids.sort();
};
const offer = async (events, fields = {}) => {
  const f = { project_id: h.PROJECT, name: "All games", event_ids: list(events), percent: 20, status: "On sale", ...fields };
  const keys = Object.keys(f);
  return (await h.one(`insert into events.season_tickets (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")}) returning id`, Object.values(f))).id;
};
const hold = (events, seats, token) => h.call("service", "hold_season_seats", { p_events: list(events), p_seats: list(seats), p_token: token, p_minutes: 10 });
const taken = (events, token = "") => h.call("service", "season_taken", { p_events: list(events), p_token: token });
const buy = async (events, seats, token) => {
  const plan = events.map((eventId) => ({ eventId, season: { name: "All games", percent: 20 }, ticket: "Standard", ticketId: "std", price: 40, quote: { total: 40 * seats.length, unit: 40, unlocked: true, record: { currency: "usd" } } }));
  const row = [await offer(events), h.PROJECT, "Ana", "ana@example.test", list(seats), JSON.stringify(plan), 40 * seats.length * events.length, "usd", token];
  return (await h.one("insert into events.season_orders (season_id, project_id, buyer_name, buyer_email, seat_ids, plan, amount, currency, session_token) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id", row)).id;
};
const book = (id, session = null, intent = null) => h.call("service", "book_season_order", { p_order: id, p_session: session, p_intent: intent });
const holds = async (event, token) => (await h.db.query("select seat_id from events.seat_holds where event_id = $1 and session_token = $2", [event, token])).rows.map((r) => r.seat_id);

test("a seat is held at every event or at none", sql, async () => {
  const events = await games(3);
  const [a, b] = [await chair(), await chair()];
  await h.as("service", "select * from events.hold_seats($1, $2, 'someone', 10)", [events[1], list([b])]);
  assert.deepEqual(await taken(events), [b]);
  const got = await hold(events, [a, b], "mine");
  assert.deepEqual([got.held, got.rejected], [[a], [b]]);
  assert.ok(new Date(got.expiresAt) > new Date());
  for (const event of events) assert.deepEqual(await holds(event, "mine"), [a]);
  // Your own holds never count as taken, and letting go frees every event.
  assert.deepEqual(await taken(events, "mine"), [b]);
  await h.call("service", "release_season_seats", { p_events: list(events), p_token: "mine" });
  assert.deepEqual(await taken(events), [b]);
});

test("one payment books an order at every event, once", sql, async () => {
  const events = await games(3);
  const seats = [await chair(), await chair()];
  await hold(events, seats, "t1");
  const id = await buy(events, seats, "t1");
  assert.equal(await book(id, "cs_season", "pi_season"), "booked");
  const { rows } = await h.db.query("select event_id, quantity, total::float as total, stripe_session_id as session, stripe_payment_intent_id as intent, metadata->'season' as season from events.event_orders where metadata->'season'->>'id' = $1 order by event_id", [id]);
  assert.deepEqual(rows.map((r) => [r.event_id, r.quantity, r.total, r.session, r.intent, r.season.index, r.season.events]), events.map((e, i) => [e, 2, 80, i ? null : "cs_season", "pi_season", i, 3]));
  for (const event of events) {
    const s = await h.one("select sold, metadata->'ticketSold'->>'std' as std, (select count(*)::int from events.seat_assignments a where a.event_id = e.id and a.price = 40 and a.ticket_id = 'std') as seats from events.events e where id = $1", [event]);
    assert.deepEqual([s.sold, s.std, s.seats], [2, "2", 2]);
    assert.deepEqual(await holds(event, "t1"), []);
  }
  const saved = await h.one("select status, order_ids from events.season_orders where id = $1", [id]);
  assert.deepEqual([saved.status, saved.order_ids.length], ["Booked", 3]);
  assert.deepEqual([await book(id, "cs_season", "pi_season"), await book(id, "cs_other", "pi_other")], ["already", "over"]);
});

test("a seat lost at the last event leaves every other event untouched", sql, async () => {
  const events = await games(3);
  const seat = await chair();
  const id = await buy(events, [seat], "t2");
  await h.db.query("insert into events.seat_assignments (event_id, seat_id, attendee_name, status) values ($1, $2, 'Guest', 'comp')", [events[2], seat]);
  assert.equal(await book(id, "cs_lost", "pi_lost"), "taken");
  assert.equal((await h.one("select count(*)::int as n from events.event_orders where event_id = any($1::uuid[])", [list(events)])).n, 0);
  assert.equal((await h.one("select sum(sold)::int as n from events.events where id = any($1::uuid[])", [list(events)])).n, 0);
  assert.equal((await h.one("select status from events.season_orders where id = $1", [id])).status, "Awaiting payment");
});

test("only somebody who may edit every event can sell its seats, and buyers can't call the booking", sql, async () => {
  const events = await games(2);
  const add = (who, project, ids) => h.as(who, "insert into events.season_tickets (project_id, name, event_ids) values ($1, 'X', $2) returning id", [project, list(ids)]);
  assert.ok((await add(h.U.owner, h.PROJECT, events))[0]?.id);
  assert.ok((await add(h.U.outsider, h.PROJECT, events)).error);
  const foreign = await h.event({ project_id: h.OTHER_PROJECT });
  assert.ok((await add(h.U.owner, h.PROJECT, [...events, foreign])).error);
  for (const who of [null, h.U.owner]) {
    assert.ok((await h.call(who, "book_season_order", { p_order: events[0] })).error);
    assert.ok((await h.call(who, "hold_season_seats", { p_events: list(events), p_seats: "{}", p_token: "x" })).error);
  }
});

test("the season's list follows an order that gets a new id", sql, async () => {
  const events = await games(2);
  const seats = [await chair()];
  await hold(events, seats, "t-move");
  const id = await buy(events, seats, "t-move");
  await book(id, "cs_move", "pi_move");
  const list_ = async () => (await h.one("select order_ids from events.season_orders where id = $1", [id])).order_ids;
  const [first, second] = await list_();
  const [replaced] = await h.as("service", "select * from events.reissue_ticket($1, 'staff')", [first]);
  assert.equal(replaced.ok, true);
  assert.deepEqual(await list_(), [replaced.new_order_id, second]);
  const transfer = (await h.one("insert into events.ticket_transfers (order_id, event_id, project_id, from_name, from_email, to_name, to_email, status, expires_at) select o.id, o.event_id, o.project_id, 'Ana', 'ana@example.test', 'Bo', 'bo@example.test', 'Offered', now() + interval '1 day' from events.event_orders o where o.id = $1 returning id", [second])).id;
  const [moved] = await h.as("service", "select * from events.complete_transfer($1, 'bo@example.test')", [transfer]);
  assert.equal(moved.ok, true);
  assert.deepEqual(await list_(), [replaced.new_order_id, moved.new_order_id]);
});
