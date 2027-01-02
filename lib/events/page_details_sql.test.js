import test, { after, before } from "node:test";
import assert from "node:assert/strict";

import { harnessPath, openHarness } from "../analytics/sql_harness.js";

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
before(async () => { if (harnessPath) h = await openHarness(); });
after(async () => { await h?.db.close(); });

test("team names typed in by hand stay on the page until a co-host has an account", sql, async () => {
  const id = await h.event({ metadata: { team: [{ name: "Priya", role: "Host", email: "priya@example.test" }] } });
  const team = async () => (await h.one("select events.event_page_extras(e) -> 'team' as team from events.events e where id = $1", [id])).team;
  assert.deepEqual(await team(), [{ name: "Priya", role: "Host", avatarUrl: null }]);
  await h.db.query("insert into events.event_team_members (event_id, project_id, user_id, name, email, role, status) values ($1, $2, $3, 'Sam', 'outsider@example.test', 'Co-host', 'active')", [id, h.PROJECT, h.U.outsider]);
  assert.deepEqual((await team()).map((t) => t.name), ["Sam"]);
});

test("erasing a person leaves others whose address only looks alike", sql, async () => {
  const clean = async (value) => (await h.one("select events.redact_json($1::jsonb, 'ann@x.com', '{}'::text[]) as out", [JSON.stringify(value)])).out;
  assert.equal(await clean("Sent to ann@x.com."), "Sent to Erased.");
  assert.equal(await clean("Ann@X.com, joann@x.com"), "Erased, joann@x.com");
  assert.equal(await clean("ann@x.com.au and ann@x.community"), "ann@x.com.au and ann@x.community");
  assert.deepEqual(await clean({ to: ["ann@x.com", "bo@x.com"] }), { to: ["Erased", "bo@x.com"] });
});

test("a group order takes its own places in a standing zone", sql, async () => {
  const map = (await h.one("insert into events.seat_maps (project_id, name) values ($1, 'Floor') returning id", [h.PROJECT])).id;
  const pit = (await h.one("insert into events.seat_map_sections (seat_map_id, name, kind, capacity) values ($1, 'Pit', 'ga', 10) returning id", [map])).id;
  const id = await h.event({ metadata: { tickets: [{ id: "std", name: "Standard", price: 0, qty: 10 }], ticketRules: { groupPurchase: true }, groupPurchase: { minSize: 3 }, seating: { seatMapId: map, sectionTiers: { [pit]: "std" } } } });
  const left = async () => (await h.one("select events.standing_places_left($1, 'std') as n", [id])).n;
  assert.equal(await left(), 10);
  const people = ["ann", "bo", "cy"].map((name) => ({ name, email: `${name}@example.test` }));
  const rows = await h.as("service", "select * from events.buy_ticket(p_event_id => $1, p_name => 'Boss', p_email => 'boss@example.test', p_ticket => 'Standard', p_price => 0, p_qty => 3, p_tier_id => 'std', p_attendees => $2)", [id, JSON.stringify(people)]);
  assert.equal(rows.error, undefined);
  assert.equal(rows[0].ok, true);
  assert.equal(await left(), 7);
});
