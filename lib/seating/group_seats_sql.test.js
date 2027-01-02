import test, { after, before } from "node:test";
import assert from "node:assert/strict";

import { harnessPath, openHarness } from "../analytics/sql_harness.js";

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
let map;
let section;
before(async () => {
  if (!harnessPath) return;
  h = await openHarness();
  map = (await h.one("insert into events.seat_maps (project_id, name) values ($1, 'Hall') returning id", [h.PROJECT])).id;
  section = (await h.one("insert into events.seat_map_sections (seat_map_id, name) values ($1, 'A') returning id", [map])).id;
});
after(async () => { await h?.db.close(); });

let n = 0;
const chair = async () => (await h.one("insert into events.seats (seat_map_id, section_id, row_label, seat_label) values ($1, $2, 'A', $3) returning id", [map, section, String((n += 1))])).id;
const show = () => h.event({ metadata: { tickets: [{ id: "std", name: "Standard", price: 20, qty: 10 }], ticketRules: { groupPurchase: true }, groupPurchase: { minSize: 3 }, seating: { seatMapId: map, sectionTiers: { [section]: "std" } } } });
const people = ["ann", "bo", "cy"].map((name) => ({ name, email: `${name}@example.test` }));
const buy = async (event, seats, attendees, session) =>
  (await h.as("service", "select * from events.buy_seats(p_event_id => $1, p_name => 'Boss', p_email => 'boss@example.test', p_ticket => 'Standard', p_price => 20, p_tier_id => 'std', p_attendees => $2, p_seat_ids => $3, p_seat_token => 'tok', p_stripe_session_id => $4)", [event, attendees && JSON.stringify(attendees), `{${seats.join(",")}}`, session]))[0];
const taken = async (event) => (await h.db.query("select a.seat_id, a.attendee_email, o.buyer_email from events.seat_assignments a join events.event_orders o on o.id = a.order_id where a.event_id = $1 and a.released_at is null", [event])).rows;

test("each person in a group holds their own seat, and a refund frees only that one", sql, async () => {
  const event = await show();
  const seats = [await chair(), await chair(), await chair()];
  const res = await buy(event, seats, people, "cs_group");
  assert.equal(res.ok, true);
  const rows = await taken(event);
  assert.deepEqual(seats.map((id) => rows.find((r) => r.seat_id === id)?.buyer_email), people.map((p) => p.email));
  assert.ok(rows.every((r) => r.attendee_email === r.buyer_email));

  await h.db.query("update events.event_orders set refunded_total = total, status = 'refunded' where id = $1", [res.order_id]);
  assert.deepEqual((await taken(event)).map((r) => r.buyer_email).sort(), ["bo@example.test", "cy@example.test"]);
  assert.equal((await h.one("select sold from events.events where id = $1", [event])).sold, 2);
});

test("an order for one buyer keeps all its seats", sql, async () => {
  const event = await show();
  const seats = [await chair(), await chair()];
  const res = await buy(event, seats, null, "cs_one");
  assert.equal(res.ok, true);
  assert.deepEqual((await taken(event)).map((r) => [r.attendee_email, r.buyer_email]), [["boss@example.test", "boss@example.test"], ["boss@example.test", "boss@example.test"]]);
});
