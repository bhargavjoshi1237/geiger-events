import test, { after, before } from "node:test";
import assert from "node:assert/strict";

import { harnessPath, openHarness } from "../analytics/sql_harness.js";
import { planBulkEdit, undoEdit } from "./bulk_edit.js";

const skip = harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests";
let h;
before(async () => { if (!skip) h = await openHarness(); });
after(async () => { await h?.db.close(); });

const TICKETS = [{ id: "a", name: "Adult", price: 60 }, { id: "f", name: "Carer", price: 0 }];
const add = (fields = {}) => h.event({ metadata: { tickets: TICKETS, ticketSold: { a: 4 } }, ...fields });
const row = (id) => h.one("select status, visibility, is_listable, to_char(event_date, 'YYYY-MM-DD') as event_date, event_time, metadata from events.events where id = $1", [id]);
const save = (who, edits) => h.call(who, "bulk_edit_events", { p_edits: edits });
const view = (id, r) => ({ id, name: "Event", status: r.status, visibility: r.visibility, isListable: r.is_listable, date: r.event_date, time: r.event_time, timezone: "Europe/London", sold: 0, ...r.metadata });
const plan = async (id, change) => planBulkEdit([view(id, await row(id))], change)[0].edit;

test("a planned change is saved, leaves the sales counters alone, and can be undone", { skip }, async () => {
  const id = await add();
  const edit = await plan(id, { kind: "prices", how: "up", unit: "percent", amount: 10 });
  assert.equal((await save(h.U.owner, [edit]))[0].status, "ok");
  assert.deepEqual((await row(id)).metadata, { tickets: [{ id: "a", name: "Adult", price: 66 }, { id: "f", name: "Carer", price: 0 }], ticketSold: { a: 4 } });
  await save(h.U.owner, [undoEdit(edit)]);
  assert.deepEqual((await row(id)).metadata.tickets, TICKETS);
});

test("an event somebody changed meanwhile is left alone, and the others are still saved", { skip }, async () => {
  const [one, two] = [await add(), await add()];
  const edits = [await plan(one, { kind: "dates", days: 7, time: "20:00" }), await plan(two, { kind: "dates", days: 7, time: "20:00" })];
  await h.db.query("update events.events set event_time = '18:00' where id = $1", [one]);
  const status = Object.fromEntries((await save(h.U.owner, edits)).map((r) => [r.id, r.status]));
  assert.deepEqual(status, { [one]: "changed", [two]: "ok" });
  assert.deepEqual([(await row(one)).event_date, (await row(two)).event_date, (await row(two)).event_time], ["2026-12-30", "2027-01-06", "20:00"]);
});

test("a sale in the meantime doesn't count as an edit", { skip }, async () => {
  const id = await add();
  const edit = await plan(id, { kind: "field", field: "visibility", value: "Private" });
  await h.db.query("update events.events set sold = 9, metadata = jsonb_set(metadata, '{ticketSold,a}', '9') where id = $1", [id]);
  assert.equal((await save(h.U.owner, [edit]))[0].status, "ok");
  assert.deepEqual([(await row(id)).visibility, (await row(id)).metadata.ticketSold], ["Private", { a: 9 }]);
});

test("strangers and signed-out visitors change nothing", { skip }, async () => {
  const id = await add();
  const edit = await plan(id, { kind: "field", field: "isListable", value: true });
  assert.equal((await save(h.U.outsider, [edit]))[0].status, "denied");
  assert.ok((await save(null, [edit])).error);
  assert.equal((await row(id)).is_listable, false);
});

test("only the listed fields can be sent, and never the sales counters", { skip }, async () => {
  const id = await add();
  assert.match((await save(h.U.owner, [{ id, columns: { revenue: 1 } }])).error, /can't be changed in bulk/);
  assert.match((await save(h.U.owner, [{ id, settings: { ticketSold: {} } }])).error, /counters/);
});

test("a deleted event is reported, and a setting saved as null is removed", { skip }, async () => {
  const [gone, id] = [await add(), await add()];
  await h.db.query("update events.events set deleted_at = now() where id = $1", [gone]);
  assert.equal((await save(h.U.owner, [{ id: gone, columns: { status: "Draft" }, seenColumns: { status: "On Sale" } }]))[0].status, "gone");
  await save(h.U.owner, [{ id, settings: { tickets: null }, seenSettings: { tickets: TICKETS } }]);
  assert.equal("tickets" in (await row(id)).metadata, false);
});
