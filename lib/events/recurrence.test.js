import assert from "node:assert/strict";
import test from "node:test";

import { eventStartsAt } from "./event_moment.js";
import { addMonths, datesToCreate, describeRule, occurrenceDates, occurrenceRow, seriesRule, shiftDates } from "./recurrence.js";

const upTo = (rule, start, to = "2030-01-01", from) => occurrenceDates(rule, start, { to, ...(from ? { from } : {}) });

test("daily and weekly rules, counting the first date", () => {
  assert.deepEqual(upTo({ freq: "daily", interval: 3, ends: "after", count: 3 }, "2026-02-27"), ["2026-02-27", "2026-03-02", "2026-03-05"]);
  assert.deepEqual(upTo({ freq: "weekly", days: ["Thu", "Tue"], ends: "after", count: 5 }, "2026-01-06"), ["2026-01-06", "2026-01-08", "2026-01-13", "2026-01-15", "2026-01-20"]);
});

test("every other week keeps to the first event's week", () => {
  assert.deepEqual(upTo({ freq: "weekly", interval: 2, days: ["Mon", "Fri"], ends: "after", count: 4 }, "2026-01-07"), ["2026-01-07", "2026-01-09", "2026-01-19", "2026-01-23"]);
});

test("monthly on the 31st uses the last day of short months and comes back", () => {
  assert.deepEqual(upTo({ freq: "monthly", ends: "after", count: 5 }, "2028-01-31"), ["2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30", "2028-05-31"]);
  assert.equal(addMonths("2026-11-30", 3), "2027-02-28");
});

test("monthly on the same weekday", () => {
  assert.deepEqual(upTo({ freq: "monthly", monthlyOn: "weekday", ends: "after", count: 3 }, "2026-01-13"), ["2026-01-13", "2026-02-10", "2026-03-10"]);
  // The fifth Friday becomes the last Friday of a month with four.
  assert.deepEqual(upTo({ freq: "monthly", monthlyOn: "weekday", ends: "after", count: 3 }, "2026-01-30"), ["2026-01-30", "2026-02-27", "2026-03-27"]);
});

test("end dates are kept to, and an end date left empty creates nothing", () => {
  assert.deepEqual(upTo({ freq: "weekly", ends: "on", until: "2026-01-20" }, "2026-01-06"), ["2026-01-06", "2026-01-13", "2026-01-20"]);
  assert.deepEqual(upTo({ freq: "weekly", ends: "on", until: "" }, "2026-01-06"), []);
});

test("only coming dates inside the window that don't exist yet are created", () => {
  const rule = { freq: "weekly", ends: "never", aheadDays: 30 };
  const now = new Date("2026-03-01T12:00:00Z");
  assert.deepEqual(datesToCreate(rule, "2026-01-06", { timezone: "Europe/London", now, taken: ["2026-03-10"] }), ["2026-03-03", "2026-03-17", "2026-03-24", "2026-03-31"]);
});

test("today is the event's own today", () => {
  const rule = { freq: "daily", ends: "never", aheadDays: 30 };
  const now = new Date("2026-06-10T03:00:00Z");
  assert.equal(datesToCreate(rule, "2026-01-01", { timezone: "America/Los_Angeles", now })[0], "2026-06-09");
  assert.equal(datesToCreate(rule, "2026-01-01", { timezone: "Asia/Tokyo", now })[0], "2026-06-10");
});

test("a 7 pm event stays at 7 pm when the clocks change", () => {
  const source = { id: "a", name: "Club", status: "Published", event_date: "2026-03-05", event_time: "19:00", timezone: "America/New_York", metadata: {} };
  const starts = ["2026-03-05", "2026-03-12"].map((date) => {
    const row = occurrenceRow(source, date, { id: date, sourceId: "a" });
    return eventStartsAt({ date: row.event_date, time: row.event_time, timezone: row.timezone }).toISOString();
  });
  assert.deepEqual(starts, ["2026-03-06T00:00:00.000Z", "2026-03-12T23:00:00.000Z"]);
});

test("sale windows and deadlines move with the event, in its own clock time", () => {
  const shifted = shiftDates({ rsvp: { deadline: "2026-03-20" }, tickets: [{ id: "t", saleStart: "2026-03-20T09:00", endsAt: "2026-03-20T09:00:00.000Z", createdAt: "2026-01-01T00:00:00Z" }] }, 14, "Europe/London");
  assert.equal(shifted.rsvp.deadline, "2026-04-03");
  assert.equal(shifted.tickets[0].saleStart, "2026-04-03T09:00");
  // 9:00 in London before and after the clocks go forward.
  assert.equal(shifted.tickets[0].endsAt, "2026-04-03T08:00:00.000Z");
  assert.equal(shifted.tickets[0].createdAt, "2026-01-01T00:00:00Z");
});

test("a copy carries no sales, no repeat rule, and is a draft unless told otherwise", () => {
  const source = { id: "a", project_id: "p", name: "Club", status: "On Sale", is_listable: true, event_date: "2026-01-06", timezone: "Europe/London", metadata: { ticketSold: { t: 9 }, recurring: { active: true }, tickets: [{ id: "t" }], endDate: "2026-01-07", draftCheck: { final: "done" }, firstPublished: { at: "2025-12-01T09:00:00Z" } } };
  const draft = occurrenceRow(source, "2026-01-13", { id: "b", sourceId: "a" });
  assert.equal(draft.status, "Draft");
  assert.equal(draft.is_listable, false);
  assert.deepEqual(draft.metadata, { tickets: [{ id: "t" }], endDate: "2026-01-14", occurrence: { sourceId: "a", date: "2026-01-13" } });
  assert.equal(occurrenceRow(source, "2026-01-13", { id: "b", sourceId: "a", publish: true }).status, "On Sale");
  assert.equal(occurrenceRow({ ...source, status: "Draft" }, "2026-01-13", { id: "b", sourceId: "a", publish: true }).status, "Draft");
});

test("rules read as sentences, and a series cadence becomes a rule", () => {
  assert.equal(describeRule({ freq: "weekly", interval: 2, days: ["Tue", "Thu"], ends: "after", count: 8 }), "Every 2 weeks on Tuesday and Thursday, 8 times");
  assert.equal(describeRule({ freq: "monthly", monthlyOn: "weekday", ends: "never" }, "2026-01-13"), "Every month on the second Tuesday, with no end date");
  assert.deepEqual(upTo(seriesRule("Quarterly", { count: 3 }), "2026-01-31"), ["2026-01-31", "2026-04-30", "2026-07-31"]);
});
