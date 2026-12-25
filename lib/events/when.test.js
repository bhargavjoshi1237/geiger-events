import assert from "node:assert/strict";
import test from "node:test";

import { plainGmt } from "../meetings/time.js";
import { eventEndWall, eventInstants, eventWhen, scheduleProblem } from "./when.js";

const base = { date: "2026-07-10", time: "19:00", timezone: "Europe/London", type: "In-person" };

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
  assert.equal(when.line, "Jul 10, 2026 · 19:00 – 22:30 GMT+1");
  assert.equal(when.doors, "18:00");
  assert.equal(eventWhen({ ...base, timezoneSettings: { format: "12h", showLabel: false }, location: { ends: "22:30" } }).line, "Jul 10, 2026 · 7:00 PM – 10:30 PM");
  assert.equal(eventWhen({ ...base, location: { ends: "2026-07-12T17:00" } }).line, "Jul 10, 2026 – Jul 12, 2026 · 19:00 GMT+1");
  assert.equal(eventWhen({ ...base, time: "22:00", location: { ends: "2026-07-11T02:00" } }).line, "Jul 10, 2026 · 22:00 – 02:00 GMT+1");
  // Doors at the start time say nothing new.
  assert.equal(eventWhen({ ...base, location: { doorsOpen: "19:00" } }).doors, "");
});

test("the reader's own time shows only for events people can join from elsewhere", () => {
  assert.equal(eventWhen({ ...base, type: "Online" }, { visitorZone: "Asia/Tokyo" }).local, "Sat, Jul 11, 03:00");
  assert.equal(eventWhen({ ...base, type: "Online" }, { visitorZone: "Europe/London" }).local, "");
  assert.equal(eventWhen(base, { visitorZone: "Asia/Tokyo" }).local, "");
  assert.equal(eventWhen({ ...base, type: "Hybrid", timezoneSettings: { localTz: false } }, { visitorZone: "Asia/Tokyo" }).local, "");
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
