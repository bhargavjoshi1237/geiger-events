import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { reportMessage } from "./report_email.js";
import { cleanRecipients, lastDue, nextDue, reportToSend } from "./schedule.js";
import { harnessPath, openHarness } from "./sql_harness.js";

const at = (text) => new Date(text);
const pick = ({ at: when, from, to, days }) => [when.toISOString(), from, to, days];

test("a report covers full days only, in the project's own time zone", () => {
  // Thursday 24 December, 08:30 in Lisbon and 03:30 in New York.
  const now = at("2026-12-24T08:30:00Z");
  assert.deepEqual(pick(lastDue({ frequency: "Daily", time: "08:00" }, "Europe/Lisbon", now)), ["2026-12-24T08:00:00.000Z", "2026-12-23", "2026-12-23", 1]);
  assert.deepEqual(pick(lastDue({ frequency: "Daily", time: "08:00" }, "America/New_York", now)), ["2026-12-23T13:00:00.000Z", "2026-12-22", "2026-12-22", 1]);
  assert.deepEqual(pick(lastDue({ frequency: "Weekly", time: "08:00" }, "Europe/Lisbon", now)), ["2026-12-21T08:00:00.000Z", "2026-12-14", "2026-12-20", 7]);
  assert.deepEqual(pick(lastDue({ frequency: "Monthly" }, "Europe/Lisbon", now)), ["2026-12-01T08:00:00.000Z", "2026-11-01", "2026-11-30", 30]);
  assert.deepEqual(pick(lastDue({ frequency: "Monthly", time: "09:00" }, "Europe/Lisbon", at("2027-01-01T08:00:00Z"))), ["2026-12-01T09:00:00.000Z", "2026-11-01", "2026-11-30", 30]);
  assert.equal(nextDue({ frequency: "Weekly", time: "08:00" }, "Europe/Lisbon", now).toISOString(), "2026-12-28T08:00:00.000Z");
  assert.equal(nextDue({ frequency: "Monthly", time: "08:00" }, "Europe/Paris", now).toISOString(), "2027-01-01T07:00:00.000Z");
});

test("nothing goes out late, before the report was saved, or to nobody", () => {
  const now = at("2026-12-24T08:30:00Z");
  const record = { status: "Active", saved_by: "me", saved_at: "2026-12-01T00:00:00Z", config: { frequency: "Daily", time: "08:00", recipients: ["a@example.test"] } };
  assert.equal(reportToSend(record, "UTC", now).to, "2026-12-23");
  assert.equal(reportToSend({ ...record, status: "Paused" }, "UTC", now), null);
  assert.equal(reportToSend({ ...record, saved_by: null }, "UTC", now), null);
  assert.equal(reportToSend({ ...record, saved_at: "2026-12-24T08:10:00Z" }, "UTC", now), null);
  assert.equal(reportToSend({ ...record, config: { ...record.config, recipients: ["nope"] } }, "UTC", now), null);
  assert.equal(reportToSend({ ...record, config: { ...record.config, frequency: "Weekly" } }, "UTC", now), null);
});

test("recipients are cleaned and capped", () => {
  assert.deepEqual(cleanRecipients([" A@Example.test", "a@example.test", "b@", "c@example.test\r\nBcc: d@example.test", null]), ["a@example.test"]);
  assert.equal(cleanRecipients(Array.from({ length: 50 }, (_, i) => `p${i}@example.test`)).length, 20);
});

test("the email and its file keep currencies apart and escape what people typed", () => {
  const report = {
    allOrders: 3, orders: 3, tickets: 4, previous: null, test: { orders: 1 },
    money: [{ currency: "gbp", gross: 100, refunded: 20, net: 80, tax_kept: 10 }, { currency: "eur", gross: 40, refunded: 0, net: 40, tax_kept: 0 }],
    series: [{ day: "2026-12-14", currency: "gbp", orders: 2, tickets: 3, gross: 100, net: 80 }],
    events: [{ name: "<b>Gala</b>", currency: "gbp", orders: 2, tickets: 3, gross: 100, refunded: 20, net: 80 }],
  };
  const message = reportMessage({ title: "Weekly", type: "Sales", from: "2026-12-14", to: "2026-12-20", report, projectName: "Studio" });
  const html = message.html("https://example.test/f");
  assert.equal(message.subject, "Weekly: 14 December 2026 to 20 December 2026");
  assert.ok(html.includes("£80 + €40") && html.includes("&lt;b&gt;Gala") && !html.includes("<b>Gala") && html.includes("paid with test cards"));
  assert.equal(message.file.split("\r\n")[0], "Day,Currency,Orders,Tickets,Before refunds,Net sales");
  assert.equal(message.fileName, "sales-2026-12-14-to-2026-12-20.csv");
  const money = reportMessage({ type: "Financial", from: "2026-12-20", to: "2026-12-20", report });
  assert.ok(money.html("").includes("Net sales (EUR)"));
});

const options = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
before(async () => {
  if (harnessPath) h = await openHarness();
});
after(async () => {
  await h?.db.close();
});

test("a report shows what its last saver may see, and stops when they lose access", options, async () => {
  const id = await h.event();
  await h.order({ event_id: id, total: 50, created_at: "2026-12-10T12:00:00Z" });
  const config = JSON.stringify({ type: "Sales", eventId: "all", frequency: "Weekly", recipients: ["a@example.test"] });
  const insert = (who, creator) => h.as(who, "insert into events.analytics_records (project_id, module, name, status, config, created_by, saved_by) values ($1, 'report', 'R', 'Active', $2, $3, $3) returning id, saved_by, created_by", [h.PROJECT, config, creator]);
  const [mine] = await insert(h.U.owner, h.U.outsider);
  assert.deepEqual([mine.saved_by, mine.created_by], [h.U.owner, h.U.owner], "nobody can save a report in someone else's name");
  const run = () => h.call("service", "scheduled_report", { p_record: mine.id, p_days: 7, p_to: "2026-12-13" });
  const report = await run();
  assert.deepEqual([report.orders, report.money[0].net], [1, 50]);
  assert.ok((await h.call(h.U.owner, "scheduled_report", { p_record: mine.id, p_days: 7, p_to: "2026-12-13" })).error, "people can't call it themselves");
  await h.db.query("update events.analytics_records set saved_by = $2 where id = $1", [mine.id, h.U.outsider]);
  assert.ok((await run()).error);
  const [row] = await h.as(h.U.owner, "select * from events.report_schedule($1)", [h.PROJECT]);
  assert.deepEqual([row.record_id, row.ready, row.last_status], [mine.id, true, null]);
});

test("a period is sent once, and a run that broke off is picked up again", options, async () => {
  const [record] = (await h.db.query("insert into events.analytics_records (project_id, module, name, status, config) values ($1, 'report', 'R2', 'Active', '{}') returning id", [h.PROJECT])).rows;
  const add = () => h.db.query("insert into events.report_sends (record_id, project_id, period_from, period_to) values ($1, $2, '2026-12-14', '2026-12-20') on conflict (record_id, period_to) do nothing", [record.id, h.PROJECT]);
  await add();
  await add();
  const claim = async () => (await h.db.query("select * from events.claim_report_sends(5)")).rows.filter((r) => r.record_id === record.id);
  assert.equal((await claim()).length, 1);
  assert.equal((await claim()).length, 0);
  await h.db.query("update events.report_sends set lease_until = now() - interval '1 minute' where record_id = $1", [record.id]);
  const [again] = await claim();
  assert.equal(again.attempts, 2);
});
