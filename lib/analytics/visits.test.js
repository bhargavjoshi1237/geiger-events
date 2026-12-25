import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { harnessPath, openHarness } from "./sql_harness.js";

const options = { skip: harnessPath ? false : "set EVENTS_SQL_HARNESS to run the SQL tests" };
let h;
before(async () => {
  if (harnessPath) h = await openHarness();
});
after(async () => {
  await h?.db.close();
});

const visit = (event, over = {}) => h.call("service", "note_page_visit", { p_event: event, p_ip: "10.0.0.1", p_agent: "Firefox", ...over });

test("a visit is followed from the page to its order, and refunds lower what a source brought", options, async () => {
  const id = await h.event({ metadata: { payments: { currency: "gbp" } } });
  const first = await visit(id, { p_channel: "Search", p_source: "Google", p_device: "phone", p_country: "GB" });
  assert.equal(await visit(id), first, "coming back within half an hour is the same visit");
  const second = await visit(id, { p_ip: "10.0.0.2" });
  assert.notEqual(second, first);
  assert.equal(await h.call("service", "note_visit_step", { p_visit: first, p_event: id, p_step: "checkout" }), true);
  assert.equal(await h.call("service", "note_visit_step", { p_visit: first, p_event: id, p_step: "payment", p_email: " Ana@Example.test " }), true);
  assert.equal(await h.call("service", "note_visit_step", { p_visit: first, p_event: id, p_step: "done" }), false);
  for (const n of [0, 1]) await h.order({ event_id: id, total: 30, refunded_total: n ? 30 : 0, buyer_email: n ? "guest@example.test" : "ana@example.test", created_at: new Date().toISOString(), metadata: { group: { id: "g1", index: n } } });
  const r = await h.call(h.U.owner, "report_visits", { p_project: h.PROJECT, p_event: id });
  assert.deepEqual(r.steps, { visit: 2, checkout: 1, payment: 1, done: 1 });
  assert.equal(r.views, 3);
  assert.equal(r.visitors, 2);
  assert.deepEqual(r.money, [{ currency: "gbp", gross: 60, net: 30, orders: 1 }]);
  const google = r.sources.find((s) => s.source === "Google");
  assert.deepEqual([google.visits, google.done, google.money], [1, 1, [{ currency: "gbp", net: 30 }]]);
  assert.deepEqual(r.countries, [{ code: "GB", visits: 1 }]);
  assert.ok(r.since);
});

test("a tracked link's click and the page it opens are one visit, with the order the link brought", options, async () => {
  const id = await h.event();
  const link = (await h.one("insert into events.tracked_links (project_id, event_id, code, name, source, medium) values ($1, $2, 'abcdef123456', 'Spring', 'newsletter', 'email') returning id", [h.PROJECT, id])).id;
  const via = (await h.one("insert into events.link_visits (link_id) values ($1) returning id", [link])).id;
  const first = await visit(id, { p_ip: "10.1.1.1", p_via: via, p_channel: "Email", p_source: "made up" });
  assert.equal(await visit(id, { p_ip: "10.1.1.99", p_via: via }), first, "the same click opens the same visit");
  await h.call("service", "note_link_intent", { p_visit: via, p_event: id, p_email: "liz@example.test" });
  await h.order({ event_id: id, total: 20, buyer_email: "liz@example.test", created_at: new Date().toISOString() });
  const r = await h.call(h.U.owner, "report_visits", { p_project: h.PROJECT, p_event: id });
  assert.equal(r.visits, 1);
  assert.equal(r.views, 2);
  assert.deepEqual(r.steps, { visit: 1, checkout: 1, payment: 1, done: 1 });
  assert.deepEqual(r.sources.map((s) => [s.channel, s.source, s.done, s.money]), [["Email", "newsletter", 1, [{ currency: "usd", net: 20 }]]]);
  const stranger = await visit(id, { p_ip: "10.1.1.2", p_via: "00000000-0000-4000-8000-000000000000" });
  assert.notEqual(stranger, first);
});

test("nothing that identifies a person is stored, and yesterday's secret is gone", options, async () => {
  const id = await h.event();
  await h.db.exec("insert into events.visit_salts values (current_date - 3, 'old'); delete from events.visit_salts where day = (now() at time zone 'UTC')::date");
  const v = await visit(id, { p_ip: "203.0.113.9", p_agent: "Very Special Browser" });
  await h.call("service", "note_visit_step", { p_visit: v, p_event: id, p_step: "payment", p_email: "secret@example.test" });
  const row = JSON.stringify(await h.one("select * from events.page_visits where id = $1", [v]));
  for (const word of ["203.0.113.9", "Special", "secret@"]) assert.ok(!row.includes(word), word);
  assert.equal((await h.one("select count(*)::int as n from events.visit_salts")).n, 1);
});

test("drafts aren't counted and visitors can't call the counters or read the rows", options, async () => {
  assert.equal(await visit(await h.event({ status: "Draft" })), null);
  const id = await h.event();
  for (const who of [h.U.owner, null]) {
    assert.ok((await h.call(who, "note_page_visit", { p_event: id, p_ip: "", p_agent: "" })).error);
    assert.ok((await h.as(who, "select * from events.page_visits")).error);
  }
  assert.ok((await h.call(h.U.outsider, "report_visits", { p_project: h.PROJECT })).error);
});

test("a transferred ticket keeps its new id everywhere and is not a second sale", options, async () => {
  const id = await h.event();
  const v = await visit(id, { p_ip: "10.7.7.7" });
  await h.call("service", "note_visit_step", { p_visit: v, p_event: id, p_step: "payment", p_email: "old@example.test" });
  const now = new Date().toISOString();
  await h.order({ event_id: id, total: 40, quantity: 2, buyer_email: "old@example.test", created_at: now });
  await h.db.query("insert into events.registrations (event_id, project_id, name, email, status, created_at) values ($1, $2, 'Old', 'old@example.test', 'Confirmed', $3)", [id, h.PROJECT, now]);
  const figures = async () => {
    const sales = await h.call(h.U.owner, "report_sales", { p_project: h.PROJECT, p_event: id });
    const visits = await h.call(h.U.owner, "report_visits", { p_project: h.PROJECT, p_event: id });
    const came = await h.call(h.U.owner, "report_attendance", { p_project: h.PROJECT, p_event: id });
    return { money: sales.money, orders: sales.orders, tickets: sales.tickets, series: sales.series, done: visits.steps.done, brought: visits.money, expected: came.expected };
  };
  const before = await figures();
  const order = await h.one("select id, project_id from events.event_orders where event_id = $1", [id]);
  const transfer = await h.one("insert into events.ticket_transfers (order_id, event_id, project_id, to_name, to_email, status) values ($1, $2, $3, 'New', 'new@example.test', 'Pending') returning id", [order.id, id, h.PROJECT]);
  const done = await h.one("select * from events.complete_transfer($1, 'test')", [transfer.id]);
  assert.equal(done.ok, true);
  assert.notEqual(done.new_order_id, order.id);
  assert.equal((await h.one("select order_id from events.page_visits where id = $1", [v])).order_id, done.new_order_id);
  assert.deepEqual(await figures(), before);
  assert.deepEqual([before.orders, before.tickets, before.expected, before.done], [1, 2, 2, 1]);
});
