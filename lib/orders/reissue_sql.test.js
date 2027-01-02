import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { harnessPath, openDoor } from "../checkin/door_harness.js";

const sql = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
before(async () => { if (harnessPath) h = await openDoor(); });
after(async () => { await h?.db.close(); });

const reissue = async (order, who = "service") => {
  const rows = await h.as(who, "select * from events.reissue_ticket($1, 'staff@example.test')", [order]);
  return rows.error ? rows : rows[0];
};

test("the old code is refused at the door and the new one works", sql, async () => {
  await h.settings({});
  const id = await h.event();
  const code = await h.role("staff");
  const old = await h.order({ event_id: id });
  const res = await reissue(old);
  assert.equal(res.ok, true);
  assert.equal((await h.admit(id, code, { order: old })).reason, "transferred");
  assert.equal((await h.admit(id, code, { order: res.new_order_id })).ok, true);
  const [note] = (await h.db.query("select type, actor from events.order_events where order_id = $1", [res.new_order_id])).rows;
  assert.deepEqual(note, { type: "code_replaced", actor: "staff@example.test" });
});

test("a code can be replaced twice, and every earlier one stays refused", sql, async () => {
  await h.settings({});
  const id = await h.event();
  const code = await h.role("staff");
  const first = await h.order({ event_id: id });
  const second = (await reissue(first)).new_order_id;
  const third = (await reissue(second)).new_order_id;
  for (const old of [first, second]) assert.equal((await h.admit(id, code, { order: old })).reason, "transferred");
  assert.equal((await h.admit(id, code, { order: third })).ok, true);
});

test("the guest list code goes too, unless another order of theirs needs it", sql, async () => {
  await h.settings({});
  const id = await h.event();
  const code = await h.role("staff");
  const order = await h.order({ event_id: id, buyer_email: "ana@example.test" });
  const guest = await h.guest(id, { email: "Ana@example.test" });
  await reissue(order);
  assert.equal((await h.admit(id, code, { guest })).ok, false);

  const kept = await h.guest(id, { email: "bo@example.test" });
  const one = await h.order({ event_id: id, buyer_email: "bo@example.test" });
  await h.order({ event_id: id, buyer_email: "bo@example.test" });
  await reissue(one);
  assert.equal((await h.one("select count(*)::int as n from events.registrations where id = $1", [kept])).n, 1);
});

test("a guest who is already inside can't let somebody in with the new code", sql, async () => {
  await h.settings({});
  const id = await h.event();
  const code = await h.role("staff");
  const order = await h.order({ event_id: id, buyer_email: "cy@example.test" });
  const guest = await h.guest(id, { email: "cy@example.test" });
  await h.db.query("insert into events.nfc_credentials (event_id, project_id, nfc_uid, order_id, registration_id) values ($1, $2, '04AABB', $3, $4)", [id, h.PROJECT, order, guest]);
  assert.equal((await h.admit(id, code, { order })).already, false);
  const next = (await reissue(order)).new_order_id;
  const again = await h.admit(id, code, { order: next });
  assert.ok(again.already || again.ok === false, JSON.stringify(again));
  const badge = await h.one("select c.order_id, r.email from events.nfc_credentials c join events.registrations r on r.id = c.registration_id where c.nfc_uid = '04AABB'");
  assert.deepEqual(badge, { order_id: next, email: "cy@example.test" });
});

test("closed orders and open transfers are refused, and only the server may ask", sql, async () => {
  const id = await h.event();
  const closed = await h.order({ event_id: id, status: "cancelled" });
  assert.equal((await reissue(closed)).reason, "closed");
  const order = await h.order({ event_id: id });
  for (const who of [h.U.owner, h.U.outsider, null]) assert.ok((await reissue(order, who)).error);
  await h.db.query("insert into events.ticket_transfers (order_id, event_id, project_id, to_email, status) values ($1, $2, $3, 'x@example.test', 'Offered')", [order, id, h.PROJECT]);
  assert.equal((await reissue(order)).reason, "transferring");
});
