import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { harnessPath, openHarness } from "../analytics/sql_harness.js";

const skip = harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests";
const TICKETS = [{ id: "std", name: "Standard", price: 60, qty: 50 }, { id: "vip", name: "VIP", price: 100, qty: 2 }];
let h;
let map;
let section;
before(async () => {
  if (skip) return;
  h = await openHarness();
  map = (await h.one("insert into events.seat_maps (project_id, name) values ($1, 'Hall') returning id", [h.PROJECT])).id;
  section = (await h.one("insert into events.seat_map_sections (seat_map_id, project_id, name) values ($1, $2, 'A') returning id", [map, h.PROJECT])).id;
});
after(async () => { await h?.db.close(); });

let n = 0;
const chair = async (fields = {}) => (await h.one("insert into events.seats (seat_map_id, section_id, project_id, row_label, seat_label, kind) values ($1, $2, $3, 'A', $4, $5) returning id", [map, section, h.PROJECT, String((n += 1)), fields.kind || "standard"])).id;

// One order for two Standard seats, and an open change that moves the first to a new VIP seat for 40.
async function setup({ change = {}, sold = { std: 2 }, orderFields = {} } = {}) {
  const event = await h.event({ metadata: { tickets: TICKETS, ticketSold: sold, seating: { seatMapId: map } } });
  const order = await h.order({ event_id: event, quantity: 2, total: 120, ticket_price: 60, metadata: { tierId: "std", keep: "me" }, ...orderFields });
  const seats = [await chair(), await chair()];
  const own = [];
  for (const seat of seats) own.push((await h.one("insert into events.seat_assignments (event_id, seat_id, order_id, ticket_id, price, attendee_name) values ($1, $2, $3, 'std', 60, 'Ana') returning id", [event, seat, order])).id);
  const target = change.target || (await chair());
  const row = {
    order_id: order, event_id: event, project_id: h.PROJECT, currency: "usd", session_token: "tok", amount: 40, summary: "Seats changed", requested_by: "ana@example.test",
    moves: [{ assignmentId: own[0], fromSeat: seats[0], toSeat: target, ticketId: "vip", paid: 100 }],
    seen: { total: 120, lines: null, tierId: "std" },
    after: { ticketName: "1 × Standard, 1 × VIP", ticketPrice: 80, metadata: { tierId: null, lines: [{ ticketId: "std", name: "Standard", qty: 1, price: 60, unit: 60 }, { ticketId: "vip", name: "VIP", qty: 1, price: 100, unit: 100 }] } },
    ...change.fields,
  };
  const keys = Object.keys(row);
  const id = (await h.one(`insert into events.seat_changes (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")}) returning id`, keys.map((k) => (typeof row[k] === "object" ? JSON.stringify(row[k]) : row[k])))).id;
  return { event, order, seats, own, target, id };
}
const apply = (id, intent = "pi_1") => h.call("service", "apply_seat_change", { p_change: id, p_intent: intent, p_channel: "connected", p_account: "acct_1" });
const live = async (order) => (await h.db.query("select seat_id, ticket_id, price::float as price from events.seat_assignments where order_id = $1 and released_at is null order by price", [order])).rows;
const sold = async (event) => (await h.one("select metadata->'ticketSold' as s, metadata from events.events where id = $1", [event])).s;

test("the seat, the ticket counts and the order move together, once", { skip }, async () => {
  const s = await setup();
  assert.equal(await apply(s.id), "done");
  assert.deepEqual(await live(s.order), [{ seat_id: s.seats[1], ticket_id: "std", price: 60 }, { seat_id: s.target, ticket_id: "vip", price: 100 }]);
  assert.deepEqual(await sold(s.event), { std: 1, vip: 1 });
  const order = await h.one("select total::float as total, ticket_name, metadata from events.event_orders where id = $1", [s.order]);
  assert.deepEqual([order.total, order.ticket_name, order.metadata.keep, "tierId" in order.metadata, order.metadata.lines.length], [160, "1 × Standard, 1 × VIP", "me", false, 2]);
  assert.equal(await apply(s.id), "already");
  assert.equal(await apply(s.id, "pi_2"), "over");
  assert.equal((await h.one("select total::float as total from events.event_orders where id = $1", [s.order])).total, 160);
});

test("a refund afterwards gives back exactly what the order now holds", { skip }, async () => {
  const s = await setup();
  await apply(s.id);
  await h.db.query("update events.event_orders set refunded_total = total, status = 'refunded' where id = $1", [s.order]);
  assert.deepEqual(await sold(s.event), { std: 0, vip: 0 });
  assert.equal((await live(s.order)).length, 0);
});

test("a seat somebody else has or holds is refused, and nothing moves", { skip }, async () => {
  const s = await setup();
  await h.db.query("insert into events.seat_holds (event_id, seat_id, session_token, expires_at) values ($1, $2, 'other', now() + interval '5 minutes')", [s.event, s.target]);
  assert.equal(await apply(s.id), "taken");
  await h.db.query("update events.seat_holds set session_token = 'tok' where event_id = $1", [s.event]);
  assert.equal(await apply(s.id), "done");
  const house = await setup({ change: { target: await chair({ kind: "house" }) } });
  assert.equal(await apply(house.id), "taken");
  assert.equal((await live(house.order)).filter((r) => r.ticket_id === "std").length, 2);
});

test("a ticket that ran out is refused", { skip }, async () => {
  const s = await setup({ sold: { std: 2, vip: 2 } });
  assert.equal(await apply(s.id), "sold_out");
  assert.deepEqual(await sold(s.event), { std: 2, vip: 2 });
});

test("an order that was refunded, changed, transferred or used meanwhile is refused", { skip }, async () => {
  const refunded = await setup();
  await h.db.query("update events.event_orders set refunded_total = 120 where id = $1", [refunded.order]);
  assert.equal(await apply(refunded.id), "closed");
  const changed = await setup();
  await h.db.query("update events.event_orders set total = 130 where id = $1", [changed.order]);
  assert.equal(await apply(changed.id), "changed");
  const moved = await setup();
  await h.db.query("update events.seat_assignments set released_at = now() where id = $1", [moved.own[0]]);
  assert.equal(await apply(moved.id), "changed");
  const given = await setup();
  await h.db.query("update events.event_orders set buyer_email = 'ben@example.test' where id = $1", [given.order]);
  assert.equal(await apply(given.id), "changed");
  const used = await setup();
  await h.db.query("insert into events.checkin_attendance (event_id, order_id, project_id) values ($1, $2, $3)", [used.event, used.order, h.PROJECT]);
  assert.equal(await apply(used.id), "checked_in");
});

test("one open change per order, and it follows the order to a new id", { skip }, async () => {
  const s = await setup();
  await assert.rejects(h.db.query("insert into events.seat_changes (order_id, event_id, project_id, moves, seen, after, currency, session_token) values ($1, $2, $3, '[]', '{}', '{}', 'usd', 't')", [s.order, s.event, h.PROJECT]), /seat_changes_open_idx/);
  const id = randomUUID();
  await h.db.query("update events.event_orders set id = $1 where id = $2", [id, s.order]);
  assert.equal((await h.one("select order_id from events.seat_changes where id = $1", [s.id])).order_id, id);
});

test("only the server moves seats, and staff never see the hold or payment", { skip }, async () => {
  const s = await setup();
  for (const who of [h.U.owner, h.U.outsider, null]) assert.ok((await h.call(who, "apply_seat_change", { p_change: s.id })).error);
  assert.equal((await h.as(h.U.owner, "select id, amount from events.seat_changes where id = $1", [s.id])).length, 1);
  assert.equal((await h.as(h.U.outsider, "select id from events.seat_changes where id = $1", [s.id])).length, 0);
  assert.ok((await h.as(h.U.owner, "select session_token from events.seat_changes where id = $1", [s.id])).error);
});
