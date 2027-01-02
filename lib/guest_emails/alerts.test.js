import test from "node:test";
import assert from "node:assert/strict";

import { dueAlerts, parseEmails } from "./alerts.js";

const base = { id: "e1", name: "Gala", status: "On Sale", event_date: "2026-12-30", event_time: "19:00", timezone: "Europe/London" };
const facts = { capacity: 100, sold: 95, remaining: 5, revenue: 900, registrations: 40, waitlisted: 3, newRegistrations: [], lastOrderAt: "2026-12-20T10:00:00Z", opensAt: [] };
const run = (alert, now, extra = {}, meta = {}) => dueAlerts({ ...base, metadata: { alerts: [{ id: "a1", ...alert }], ...meta } }, { ...facts, ...extra }, new Date(now));

test("before the start: due inside the window only", () => {
  const alert = { trigger: "before_event_start", offsetValue: 1, offsetUnit: "days" };
  assert.equal(run(alert, "2026-12-29T18:00:00Z").length, 0);
  assert.equal(run(alert, "2026-12-29T19:30:00Z").length, 1);
  assert.equal(run(alert, "2026-12-30T20:00:00Z").length, 0);
});

test("a moved event gives the alert a new key", () => {
  const alert = { trigger: "before_event_start", offsetValue: 2, offsetUnit: "hours" };
  const [first] = run(alert, "2026-12-30T17:30:00Z");
  assert.match(first.key, /^alert:e1:a1:before_event_start:2026-12-30T19:00/);
});

test("registration closing follows the RSVP deadline, and needs one", () => {
  const alert = { trigger: "before_reg_close", offsetValue: 5, offsetUnit: "days" };
  assert.equal(run(alert, "2026-12-20T12:00:00Z").length, 0);
  assert.equal(run(alert, "2026-12-20T12:00:00Z", {}, { rsvp: { deadline: "2026-12-22" } }).length, 1);
  assert.equal(run(alert, "2026-12-23T12:00:00Z", {}, { rsvp: { deadline: "2026-12-22" } }).length, 0);
});

test("sales thresholds", () => {
  const now = "2026-12-20T12:00:00Z";
  assert.equal(run({ trigger: "low_inventory", threshold: 5 }, now).length, 1);
  assert.equal(run({ trigger: "low_inventory", threshold: 4 }, now).length, 0);
  assert.equal(run({ trigger: "low_inventory", threshold: 5 }, now, { remaining: null }).length, 0);
  assert.equal(run({ trigger: "sell_through", threshold: 90 }, now).length, 1);
  assert.equal(run({ trigger: "sold_out" }, now).length, 0);
  assert.equal(run({ trigger: "sold_out" }, now, { remaining: 0 }).length, 1);
  assert.equal(run({ trigger: "revenue_milestone", threshold: 1000 }, now).length, 0);
  assert.equal(run({ trigger: "stalled_sales", threshold: 3 }, "2026-12-22T12:00:00Z").length, 0);
  assert.equal(run({ trigger: "stalled_sales", threshold: 3 }, "2026-12-24T12:00:00Z").length, 1);
});

test("new registrations: one each, or one digest a day after eight", () => {
  const newRegistrations = [{ id: "r1", name: "Ada", created_at: "2026-12-20T11:30:00Z" }, { id: "r2", name: "Bo", created_at: "2026-12-19T13:00:00Z" }];
  assert.deepEqual(run({ trigger: "new_registration" }, "2026-12-20T12:00:00Z", { newRegistrations }).map((d) => d.key), ["alert:e1:a1:new_registration:r1"]);
  const digest = run({ trigger: "new_registration", digest: true }, "2026-12-20T12:00:00Z", { newRegistrations });
  assert.match(digest[0].line, /^2 new registrations/);
  assert.equal(run({ trigger: "new_registration", digest: true }, "2026-12-20T06:00:00Z", { newRegistrations }).length, 0);
});

test("switched-off and unknown alerts stay quiet, and addresses are cleaned", () => {
  assert.equal(run({ trigger: "sold_out", enabled: false }, "2026-12-20T12:00:00Z", { remaining: 0 }).length, 0);
  assert.equal(run({ trigger: "made_up" }, "2026-12-20T12:00:00Z").length, 0);
  assert.deepEqual(parseEmails("A@x.io, b@x.io; nope a@x.io"), ["a@x.io", "b@x.io"]);
});

test("the end is the one the page shows, or the end of the day without one", () => {
  const alert = { trigger: "after_event_end", offsetValue: 1, offsetUnit: "hours" };
  const ends = { location: { ends: "2026-12-31T02:00" } };
  assert.equal(run(alert, "2026-12-31T02:30:00Z", {}, ends).length, 0);
  assert.equal(run(alert, "2026-12-31T03:05:00Z", {}, ends).length, 1);
  assert.equal(run(alert, "2026-12-31T00:30:00Z").length, 0);
  assert.equal(run(alert, "2026-12-31T01:00:00Z").length, 1);
});
