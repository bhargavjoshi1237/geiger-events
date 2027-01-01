import test from "node:test";
import assert from "node:assert/strict";

import { formatScheduleTime } from "./schedule_items.js";
import { clockTime, eventDate, eventTime, eventWhen, sessionsOf } from "./when.js";

const event = { date: "2027-01-05", time: "19:00", timezone: "Europe/London" };
const having = (timezoneSettings, location) => ({ ...event, timezoneSettings, location });

const sessionAt = (time, on) => sessionsOf({ ...on, schedule: [{ time }] }).map((slot) => formatScheduleTime(slot.time, slot.clock))[0];

test("an event without settings reads as it always did", () => {
  assert.equal(eventWhen(event), "Jan 5, 2027 · 19:00");
  assert.equal(eventTime(event, { zone: true }), "19:00 GMT+0");
  assert.equal(eventDate(event, { weekday: true }), "Tue, Jan 5, 2027");
  assert.equal(eventWhen({ date: "", time: "" }), "Date to be announced");
  assert.equal(sessionAt("19:30", event), "7:30 PM");
});

test("the clock, the date style and the zone can be chosen", () => {
  assert.equal(eventWhen(having({ format: "12h", dateStyle: "day-first" })), "5 January 2027 · 7:00 PM");
  assert.equal(eventWhen(having({ format: "24h", dateStyle: "long" })), "January 5, 2027 · 19:00");
  assert.equal(eventDate(having({ dateStyle: "weekday" }), { weekday: true }), "Tuesday, January 5, 2027");
  assert.equal(eventTime(having({ showLabel: false }), { zone: true }), "19:00");
  assert.equal(sessionAt("9:05", having({ format: "24h" })), "09:05");
  assert.deepEqual(["00:00", "12:15", "noon", "25:00"].map((time) => clockTime(time, "12h")), ["12:00 AM", "12:15 PM", "noon", "25:00"]);
});

test("the end and the doors show when they are set, and can be left out", () => {
  const evening = { ends: "2027-01-05T22:30", doorsOpen: "18:15" };
  assert.equal(eventTime(having({ format: "12h" }, evening)), "7:00 PM to 10:30 PM · Doors 6:15 PM");
  assert.equal(eventTime(having({ showEnds: false, showDoors: false }, evening)), "19:00");
  assert.equal(eventWhen(having({ showTime: false }, evening)), "Jan 5, 2027");
  assert.equal(eventTime(having({}, { ends: "T22:30", doorsOpen: "19:00" })), "19:00 to 22:30");
  assert.equal(eventTime(having({}, { ends: "22:30" })), "19:00 to 22:30");
  assert.equal(eventWhen(having({}, { ends: "2027-01-07T" })), "Jan 5, 2027 to Jan 7, 2027 · 19:00");
});
