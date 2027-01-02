import test from "node:test";
import assert from "node:assert/strict";

import { plainGmt } from "../meetings/time.js";
import { formatScheduleTime } from "./schedule_items.js";
import { clockTime, eventDate, eventEndWall, eventInstants, eventTime, eventWhen, scheduleProblem, sessionsOf, whenLine } from "./when.js";

const event = { date: "2027-01-05", time: "19:00", timezone: "Europe/London" };
const having = (timezoneSettings, location) => ({ ...event, timezoneSettings, location });
const base = { date: "2026-07-10", time: "19:00", timezone: "Europe/London", type: "In-person" };

const sessionAt = (time, on) => sessionsOf({ ...on, schedule: [{ time }] }).map((slot) => formatScheduleTime(slot.time, slot.clock))[0];

test("an event without settings reads as it always did", () => {
  assert.equal(whenLine(event), "Jan 5, 2027 · 19:00");
  assert.equal(eventTime(event, { zone: true }), "19:00 GMT");
  assert.equal(eventDate(event, { weekday: true }), "Tue, Jan 5, 2027");
  assert.equal(whenLine({ date: "", time: "" }), "Date to be announced");
  assert.equal(whenLine({ ...event, time: "7pm" }), "Jan 5, 2027 · 7pm");
  assert.equal(sessionAt("19:30", event), "7:30 PM");
});

test("the clock, the date style and the zone can be chosen", () => {
  assert.equal(whenLine(having({ format: "12h", dateStyle: "day-first" })), "5 January 2027 · 7:00 PM");
  assert.equal(whenLine(having({ format: "24h", dateStyle: "long" })), "January 5, 2027 · 19:00");
  assert.equal(eventDate(having({ dateStyle: "weekday" }), { weekday: true }), "Tuesday, January 5, 2027");
  assert.equal(eventTime(having({ showLabel: false }), { zone: true }), "19:00");
  assert.equal(sessionAt("9:05", having({ format: "24h" })), "09:05");
  assert.deepEqual(["00:00", "12:15", "7:30 pm", "noon", "25:00"].map((time) => clockTime(time, "12h")), ["12:00 AM", "12:15 PM", "7:30 PM", "noon", "25:00"]);
});

test("the end and the doors show when they are set, and can be left out", () => {
  const evening = { ends: "2027-01-05T22:30", doorsOpen: "18:15" };
  assert.equal(eventTime(having({ format: "12h" }, evening)), "7:00 PM to 10:30 PM · Doors open 6:15 PM");
  assert.equal(eventTime(having({ showEnds: false, showDoors: false }, evening)), "19:00");
  assert.equal(whenLine(having({ showTime: false }, evening)), "Jan 5, 2027");
  assert.equal(eventTime(having({}, { ends: "T22:30", doorsOpen: "19:00" })), "19:00 to 22:30");
  assert.equal(eventTime(having({}, { ends: "22:30" })), "19:00 to 22:30");
  assert.equal(whenLine(having({}, { ends: "2027-01-07T" })), "Jan 5, 2027 to Jan 7, 2027 · 19:00");
  assert.equal(whenLine(having({ showEnds: false }, { ends: "2027-01-07T" })), "Jan 5, 2027 · 19:00");
});

test("over several days the hours show only when they read as each day's", () => {
  const conference = { ...event, time: "09:00" };
  assert.equal(whenLine({ ...conference, location: { ends: "2027-01-07T17:00" } }), "Jan 5, 2027 to Jan 7, 2027 · 09:00 to 17:00");
  assert.equal(whenLine({ ...event, location: { ends: "2027-01-07T17:00" } }), "Jan 5, 2027 to Jan 7, 2027 · 19:00");
});

test("an end typed as time only, date only, or both", () => {
  assert.deepEqual(eventEndWall({ ...base, location: { ends: "22:30" } }), { date: "2026-07-10", minutes: 1350 });
  assert.deepEqual(eventEndWall({ ...base, location: { ends: "2026-07-12" } }), { date: "2026-07-12", minutes: null });
  assert.deepEqual(eventEndWall({ ...base, location: { ends: "2026-07-12T17:00" } }), { date: "2026-07-12", minutes: 1020 });
  assert.deepEqual(eventEndWall({ ...base, time: "22:00", location: { ends: "02:00" } }), { date: "2026-07-11", minutes: 120 });
  assert.equal(eventEndWall({ ...base, location: { ends: "2026-07-01T17:00" } }), null);
  assert.equal(eventEndWall({ ...base, location: { ends: "" } }), null);
});

test("instants follow the event's zone across a clock change", () => {
  const night = eventInstants({ date: "2026-10-24", time: "22:00", timezone: "Europe/London", location: { ends: "2026-10-25T06:00", doorsOpen: "21:30" } });
  assert.equal(night.start.toISOString(), "2026-10-24T21:00:00.000Z");
  assert.equal(night.end.toISOString(), "2026-10-25T06:00:00.000Z");
  assert.equal(night.doors.toISOString(), "2026-10-24T20:30:00.000Z");
});

test("a page writes the date, times, zone and doors", () => {
  const when = eventWhen({ ...base, location: { ends: "22:30", doorsOpen: "18:00" } });
  assert.equal(when.line, "Jul 10, 2026 · 19:00 to 22:30 GMT+1 · Doors open 18:00");
  assert.equal(when.doors, "18:00");
  assert.equal(eventWhen({ ...base, timezoneSettings: { format: "12h", showLabel: false }, location: { ends: "22:30" } }).line, "Jul 10, 2026 · 7:00 PM to 10:30 PM");
  assert.equal(eventWhen({ ...base, location: { ends: "2026-07-12T17:00" } }).line, "Jul 10, 2026 to Jul 12, 2026 · 19:00 GMT+1");
  assert.equal(eventWhen({ ...base, time: "22:00", location: { ends: "2026-07-11T02:00" } }).line, "Jul 10, 2026 · 22:00 to 02:00 GMT+1");
  // Doors at the start time say nothing new.
  assert.equal(eventWhen({ ...base, location: { doorsOpen: "19:00" } }).doors, "");
});

test("the reader's own time shows only for events people can join from elsewhere", () => {
  assert.equal(eventWhen({ ...base, type: "Online" }, { visitorZone: "Asia/Tokyo" }).local, "Sat, Jul 11, 03:00");
  assert.equal(eventWhen({ ...base, type: "Online", visitorZone: "Asia/Tokyo" }).local, "Sat, Jul 11, 03:00");
  assert.equal(eventWhen({ ...base, type: "Online" }, { visitorZone: "Europe/London" }).local, "");
  assert.equal(eventWhen(base, { visitorZone: "Asia/Tokyo" }).local, "");
  assert.equal(eventWhen({ ...base, type: "Hybrid", timezoneSettings: { localTz: false } }, { visitorZone: "Asia/Tokyo" }).local, "");
  assert.equal(whenLine({ ...base, type: "Online" }), "Jul 10, 2026 · 19:00 GMT+1");
});

test("a page in another language writes its dates in it", () => {
  const night = { ...base, locale: "fr-FR", location: { ends: "2026-07-12", doorsOpen: "18:00" } };
  assert.equal(eventDate(night), "10 juil. 2026 – 12 juil. 2026");
  assert.equal(eventTime(night), "19:00 · Ouverture des portes : 18:00");
  assert.equal(eventDate({ ...base, locale: "en-GB" }), "Jul 10, 2026");
  assert.equal(whenLine({ locale: "de-DE" }), "Termin folgt");
});

test("no date, or a time that can't be read", () => {
  assert.equal(eventWhen({ time: "19:00" }).line, "");
  assert.equal(eventWhen({ ...base, time: "evening" }).time, "evening");
});

test("typing mistakes are caught", () => {
  assert.equal(scheduleProblem({ ...base, location: { doorsOpen: "20:00" } }), "Doors can't open after the event starts.");
  assert.equal(scheduleProblem({ ...base, location: { ends: "2026-07-09" } }), "The end must be after the start.");
  assert.equal(scheduleProblem({ ...base, location: { doorsOpen: "18:00", ends: "22:00" } }), "");
});

test("winter in London reads the same whatever the browser calls it", () => {
  assert.deepEqual(["GMT+0", "GMT", "UTC+0", "GMT+01:00", "GMT+1", "EST", undefined].map((n) => plainGmt(n)), ["GMT", "GMT", "UTC", "GMT+01:00", "GMT+1", "EST", ""]);
});
