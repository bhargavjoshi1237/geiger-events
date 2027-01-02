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

const money = (list, currency) => list.find((m) => m.currency === currency);

test("sales follow the Orders screen: cancelled orders stay in gross, refunds lower net, currencies stay apart", options, async () => {
  const gbp = await h.event({ name: "London", metadata: { payments: { currency: "gbp" } } });
  const eur = await h.event({ name: "Paris", timezone: "Europe/Paris", metadata: { payments: { currency: "eur" } } });
  await h.order({ event_id: gbp, total: 120, ticket_price: 50, quantity: 2, metadata: { tax: { amount: 20 } } });
  await h.order({ event_id: gbp, total: 60, ticket_price: 50, refunded_total: 30, buyer_email: "ben@example.test", metadata: { tax: { amount: 10 } } });
  await h.order({ event_id: gbp, total: 60, ticket_price: 60, refunded_total: 60, buyer_email: "cy@example.test" });
  await h.order({ event_id: gbp, total: 40, ticket_price: 40, cancelled_at: "2026-12-11T00:00:00Z", buyer_email: "di@example.test" });
  await h.order({ event_id: eur, total: 75.5, ticket_price: 75.5, buyer_email: "el@example.test" });
  await h.order({ event_id: eur, total: 10, ticket_price: 10, buyer_email: "fy@example.test", metadata: { currency: "USD" } });

  const all = await h.call(h.U.owner, "report_sales", { p_project: h.PROJECT });
  assert.deepEqual(
    { ...money(all.money, "gbp") },
    { currency: "gbp", gross: 280, refunded: 90, net: 190, tax: 30, tax_kept: 25, orders: 4, paid: 4 },
  );
  assert.equal(money(all.money, "eur").gross, 75.5);
  assert.equal(money(all.money, "usd").gross, 10);
  assert.equal(all.orders, 5);
  assert.equal(all.allOrders, 6);
  assert.equal(all.refundedOrders, 2);
  assert.equal(all.tickets, 5);

  const one = await h.call(h.U.owner, "report_sales", { p_project: h.PROJECT, p_event: eur });
  assert.deepEqual(one.money.map((m) => m.currency).sort(), ["eur", "usd"]);
  assert.equal(one.range.zone, "Europe/Paris");
  await h.db.exec("delete from events.event_orders");
});

test("a mixed order's money is shared between its ticket types and adds up", options, async () => {
  const id = await h.event();
  await h.order({ event_id: id, total: 90, quantity: 3, metadata: { lines: [{ name: "Adult", qty: 2, price: 40, unit: 40 }, { name: "Child", qty: 1, price: 20, unit: 20 }] } });
  await h.order({ event_id: id, total: 0, quantity: 2, metadata: { lines: [{ name: "Free", qty: 2, price: 0 }] } });
  const { ticketTypes } = await h.call(h.U.owner, "report_sales", { p_project: h.PROJECT, p_event: id });
  const of = (name) => ticketTypes.find((t) => t.name === name);
  assert.equal(Math.round(of("Adult").gross * 100), 7200);
  assert.equal(Math.round(of("Child").gross * 100), 1800);
  assert.equal(of("Adult").tickets, 2);
  assert.equal(of("Free").tickets, 2);
  await h.db.exec("delete from events.event_orders");
});

test("an order belongs to the day it was at the event", options, async () => {
  const la = await h.event({ timezone: "America/Los_Angeles" });
  const auckland = await h.event({ timezone: "Pacific/Auckland" });
  await h.order({ event_id: la, total: 10, created_at: "2026-12-10T07:59:00Z" });
  await h.order({ event_id: la, total: 10, created_at: "2026-12-10T08:00:00Z" });
  await h.order({ event_id: auckland, total: 10, created_at: "2026-12-10T11:00:00Z" });
  const days = async (event) => (await h.call(h.U.owner, "report_sales", { p_project: h.PROJECT, p_event: event })).series.map((s) => s.day);
  assert.deepEqual(await days(la), ["2026-12-09", "2026-12-10"]);
  assert.deepEqual(await days(auckland), ["2026-12-11"]);
  const last = await h.call("service", "report_sales", { p_project: h.PROJECT, p_event: la, p_days: 1, p_to: "2026-12-10" });
  assert.equal(last.orders, 1);
  assert.equal(last.previous.orders, 1);
  await h.db.exec("delete from events.event_orders");
});

test("a daylight saving change neither loses nor doubles an order", options, async () => {
  const id = await h.event({ timezone: "America/New_York" });
  // The clocks go back at 06:00 UTC on 1 November 2026.
  for (const at of ["2026-11-01T04:30:00Z", "2026-11-01T05:30:00Z", "2026-11-01T06:30:00Z", "2026-11-02T04:59:00Z", "2026-11-02T05:00:00Z"]) await h.order({ event_id: id, total: 1, created_at: at });
  const { series } = await h.call(h.U.owner, "report_sales", { p_project: h.PROJECT, p_event: id });
  assert.deepEqual(series.map((s) => [s.day, s.orders]), [["2026-11-01", 4], ["2026-11-02", 1]]);
  await h.db.exec("delete from events.event_orders");
});

test("more than 1000 orders are all counted", options, async () => {
  const id = await h.event({ capacity: 5000 });
  await h.db.query(
    `insert into events.event_orders (event_id, project_id, buyer_name, buyer_email, ticket_name, ticket_price, quantity, total, status, created_at)
     select $1, $2, 'Guest', 'guest' || n || '@example.test', 'Standard', 10.10, 1, 10.10, 'confirmed', timestamptz '2026-12-01 12:00+00' + n * interval '1 minute' from generate_series(1, 2345) n`,
    [id, h.PROJECT],
  );
  const all = await h.call(h.U.owner, "report_sales", { p_project: h.PROJECT, p_event: id });
  assert.equal(all.orders, 2345);
  assert.equal(all.money[0].gross, 23684.5);
  assert.equal(all.series.reduce((n, s) => n + s.orders, 0), 2345);
  const door = await h.call(h.U.owner, "report_attendance", { p_project: h.PROJECT, p_event: id });
  assert.equal(door.expected, 2345);
  await h.db.exec("delete from events.event_orders");
});

test("orders paid with test cards are counted and named", options, async () => {
  const id = await h.event();
  await h.order({ event_id: id, total: 25, stripe_payment_details: { channel: "demo" } });
  await h.order({ event_id: id, total: 15, stripe_payment_details: { channel: "connected", checkoutSession: { livemode: false } } });
  await h.order({ event_id: id, total: 10, stripe_payment_details: { channel: "connected", checkoutSession: { livemode: true } } });
  const { test: tests, money: sums } = await h.call(h.U.owner, "report_sales", { p_project: h.PROJECT, p_event: id });
  assert.equal(sums[0].gross, 50);
  assert.deepEqual(tests, { orders: 2, money: [{ currency: "usd", gross: 40 }] });
  await h.db.exec("delete from events.event_orders");
});

test("attendance counts people once, whichever way they were scanned", options, async () => {
  const id = await h.event({ event_date: "2026-12-01" });
  const pair = await h.order({ event_id: id, quantity: 2, total: 20 });
  await h.order({ event_id: id, quantity: 1, total: 10, buyer_email: "late@example.test" });
  await h.order({ event_id: id, quantity: 4, total: 40, refunded_total: 40, buyer_email: "gone@example.test" });
  await h.db.query("delete from events.registrations");
  const reg = async (name, email, status, party = 1) =>
    (await h.one("insert into events.registrations (event_id, project_id, name, email, status, party_size) values ($1,$2,$3,$4,$5,$6) returning id", [id, h.PROJECT, name, email, status, party])).id;
  const own = await reg("Ana", "ANA@example.test", "Confirmed");
  const guest = await reg("Gus", "gus@example.test", "Confirmed", 3);
  await reg("Wes", "wes@example.test", "Waitlisted", 5);
  const scan = (fields) => {
    const f = { event_id: id, project_id: h.PROJECT, status: "in", method: "qr", checked_in_at: "2026-12-01T18:07:00Z", ...fields };
    const keys = Object.keys(f);
    return h.db.query(`insert into events.checkin_attendance (${keys.join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(f));
  };
  await scan({ order_id: pair, party_size: 2, gate: "Main" });
  await scan({ order_id: pair, party_size: 2, status: "out", checked_in_at: "2026-12-01T19:00:00Z" });
  await scan({ order_id: pair, party_size: 2, checked_in_at: "2026-12-01T19:30:00Z" });
  await scan({ registration_id: own, party_size: 1, checked_in_at: "2026-12-01T18:20:00Z" });
  await scan({ registration_id: guest, party_size: 3, gate: "Side", checked_in_at: "2026-12-01T18:31:00Z" });
  await scan({ attendee_name: "Walk in", party_size: 1, checked_in_at: "2026-12-01T18:32:00Z" });
  const a = await h.call(h.U.owner, "report_attendance", { p_project: h.PROJECT, p_event: id });
  assert.equal(a.expected, 6);
  assert.equal(a.arrived, 6);
  assert.equal(a.extra, 1);
  assert.deepEqual(a.measured, { events: 1, expected: 6, came: 5 });
  assert.deepEqual(a.noShows, { events: 1, people: 1 });
  assert.deepEqual(a.curve, [{ minute: 1080, people: 2 }, { minute: 1110, people: 4 }]);
  assert.deepEqual(a.gates, [{ name: "Side", people: 3 }, { name: "Main", people: 2 }, { name: "No gate chosen", people: 1 }]);
  assert.equal((await h.one("select events.report_inside($1) as n", [id])).n, 6);
  await h.db.exec("delete from events.event_orders; delete from events.registrations; delete from events.checkin_attendance");
});

test("only people with access get figures, and an event role sees its own event", options, async () => {
  const mine = await h.event({ name: "Mine" });
  const other = await h.event({ name: "Other" });
  await h.order({ event_id: mine, total: 10 });
  await h.order({ event_id: other, total: 99 });
  for (const who of [h.U.outsider, null]) assert.ok((await h.call(who, "report_sales", { p_project: h.PROJECT })).error);
  assert.ok((await h.call(h.U.owner, "report_sales", { p_project: h.OTHER_PROJECT })).error);
  assert.ok((await h.call(h.U.outsider, "report_sales", { p_project: h.OTHER_PROJECT, p_event: mine })).error);
  await h.db.query("insert into events.event_team_members (event_id, project_id, user_id, role, status, name, email) values ($1,$2,$3,'Viewer','active','Mel','member@example.test')", [mine, h.PROJECT, h.U.member]);
  const seen = await h.call(h.U.member, "report_sales", { p_project: h.PROJECT });
  assert.equal(seen.error, undefined);
  assert.deepEqual(seen.events.map((e) => e.name), ["Mine"]);
  assert.ok((await h.call(h.U.member, "report_sales", { p_project: h.PROJECT, p_event: other })).error);
  for (const name of ["report_orders", "report_people"]) assert.match((await h.as(h.U.owner, `select * from events.${name}($1, null)`, [h.PROJECT])).error || "", /permission denied/);
  await h.db.exec("delete from events.event_orders; delete from events.event_team_members");
});

test("a project with nothing in it gives empty figures, not errors", options, async () => {
  await h.db.exec("delete from events.events");
  const sales = await h.call(h.U.owner, "report_sales", { p_project: h.PROJECT, p_days: 30 });
  assert.deepEqual([sales.money, sales.series, sales.events, sales.orders], [[], [], [], 0]);
  const live = await h.call(h.U.owner, "report_live", { p_project: h.PROJECT });
  assert.equal(live.minutes.length, 30);
  assert.deepEqual(live.events, []);
  assert.equal((await h.call(h.U.owner, "report_attendance", { p_project: h.PROJECT })).arrived, 0);
  assert.equal((await h.call(h.U.owner, "report_portfolio", { p_project: h.PROJECT })).count, 0);
});
