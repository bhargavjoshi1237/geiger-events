import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { harnessPath, openHarness } from "../analytics/sql_harness.js";

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
before(async () => {
  if (harnessPath) h = await openHarness();
});
after(async () => {
  await h?.db.close();
});

const session = (event, config = {}, status = "Scheduled") =>
  h.one("insert into events.conference_records (project_id, module, name, status, config) values ($1, 'session', 'Workshop', $2, $3) returning id", [h.PROJECT, status, JSON.stringify({ eventId: event, ...config })]).then((r) => r.id);
const take = (id, email) => h.call("service", "take_session_place", { p_session: id, p_email: email });

test("a session with limited places fills up, keeps a line and hands places on", sql, async () => {
  const event = await h.event();
  const limited = await session(event, { signup: "places", capacity: "1" });
  assert.equal((await take(limited, "Ana@example.test ")).status, "going");
  assert.equal((await take(limited, "bo@example.test")).status, "waiting");
  assert.deepEqual(await h.call("service", "leave_session_place", { p_session: limited, p_email: "ana@example.test" }), { left: 1, promoted: 1 });
  const strict = await session(event, { signup: "places", capacity: "1", waitlist: false });
  await take(strict, "ana@example.test");
  assert.equal((await take(strict, "bo@example.test")).error, "full");
  assert.equal((await take(await session(event, {}, "Draft"), "ana@example.test")).error, "closed");
});

test("entitled sessions hand one item to each guest with a place, once", sql, async () => {
  const event = await h.event();
  const [chosen, other] = [await session(event, { signup: "places", capacity: "1" }), await session(event)];
  const first = await h.order({ event_id: event, buyer_email: "Ana@example.test", quantity: 3 });
  const second = await h.order({ event_id: event, buyer_email: "ana@example.test", created_at: "2026-12-11T12:00:00Z" });
  const waiting = await h.order({ event_id: event, buyer_email: "bo@example.test" });
  const elsewhere = await h.order({ event_id: event, buyer_email: "cy@example.test" });
  const guest = async (email) => (await h.one("insert into events.registrations (event_id, project_id, name, email, status) values ($1, $2, 'Guest', $3, 'Confirmed') returning id", [event, h.PROJECT, email])).id;
  const [buyer, invited] = [await guest("ana@example.test"), await guest("di@example.test")];
  const free = await session(event);
  for (const [id, email] of [[chosen, "ana@example.test"], [chosen, "bo@example.test"], [other, "cy@example.test"], [free, "di@example.test"]]) await take(id, email);
  const item = await h.one("insert into events.inventory_items (project_id, name) values ($1, 'Workbook') returning id", [h.PROJECT]);
  const row = await h.one(
    "insert into events.inventory_allocations (project_id, event_id, item_id, planned_qty, issuance, qty_per_attendee, session_ids) values ($1, $2, $3, 10, 'session', 2, $4) returning id",
    [h.PROJECT, event, item.id, JSON.stringify([chosen, free])],
  );
  const owed = async (kind, id) =>
    Number((await h.one("select events.issue_entitled_units(a, events.issue_subject($1, $2, $3)) as units from events.inventory_allocations a where a.id = $4", [event, kind, id, row.id])).units);
  assert.equal(await owed("order", first), 2, "two each, for the one person with the place");
  assert.equal(await owed("order", second), 0, "not again on their second order");
  assert.equal(await owed("registration", buyer), 0, "nor on their place on the guest list");
  assert.equal(await owed("order", waiting), 0, "still in line");
  assert.equal(await owed("order", elsewhere), 0, "another session");
  assert.equal(await owed("registration", invited), 2);
});
