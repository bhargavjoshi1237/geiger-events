import assert from "node:assert/strict";
import { test } from "node:test";

import { dayDates, onNow } from "./today.js";

const session = (name, startTime, endTime, config = {}, status = "Scheduled") => ({ id: name, name, status, config: { startTime, endTime, ...config } });
const names = (list) => list.map((s) => s.name);
const at = (date, time) => new Date(`${date}T${time}:00`);
const event = { date: "2026-11-13" }; // a Friday

test("with no day picked, another day's session at the same time isn't live", () => {
  const sessions = [
    session("Opening", "09:00", "10:00", { day: "Fri", date: "2026-11-13" }),
    session("Workshop", "09:00", "10:00", { day: "Sat", date: "2026-11-14" }),
    session("Closing", "15:00", "16:00", { day: "Sat", date: "2026-11-14" }),
  ];
  const friday = onNow(sessions, { event, now: at("2026-11-13", "09:30") });
  assert.deepEqual([names(friday.live), names(friday.upcoming), friday.label], [["Opening"], [], ""]);
  const saturday = onNow(sessions, { event, now: at("2026-11-14", "09:30") });
  assert.deepEqual([names(saturday.live), names(saturday.upcoming)], [["Workshop"], ["Closing"]]);
  const before = onNow(sessions, { event, now: at("2026-11-01", "09:30") });
  assert.deepEqual([names(before.live), names(before.upcoming), before.label], [[], ["Opening"], "Fri"]);
  assert.deepEqual(onNow(sessions, { event, now: at("2026-11-20", "09:30") }).list, []);
});

test("days that only have a name are counted from the event's first day", () => {
  const byName = [session("A", "09:00", "10:00", { day: "Friday" }), session("B", "09:00", "10:00", { day: "Sunday" }), session("C", "09:00", "10:00", { day: "Sunrise" })];
  assert.deepEqual([...dayDates(byName, event)], [["Friday", "2026-11-13"], ["Sunday", "2026-11-15"], ["Sunrise", ""]]);
  const byNumber = [session("A", "09:00", "10:00", { day: "Day 1" }), session("B", "09:00", "10:00", { day: "Day 2" })];
  assert.deepEqual(names(onNow(byNumber, { event, now: at("2026-11-14", "09:30") }).live), ["B"]);
});

test("a day picked on the slide is only live on that day", () => {
  const sessions = [session("A", "09:00", "10:00", { day: "Day 1" }), session("B", "09:00", "10:00", { day: "Day 2" })];
  assert.deepEqual(names(onNow(sessions, { event, day: "Day 2", now: at("2026-11-13", "09:30") }).live), []);
  assert.deepEqual(names(onNow(sessions, { event, day: "Day 2", now: at("2026-11-13", "20:00") }).upcoming), ["B"]);
  assert.deepEqual(names(onNow(sessions, { event, day: "Day 2", now: at("2026-11-14", "09:30") }).live), ["B"]);
});

test("one day without dates follows the clock, and cancelled sessions never show", () => {
  const sessions = [session("A", "09:00", "10:00"), session("B", "09:00", "10:00", {}, "Cancelled")];
  assert.deepEqual(names(onNow(sessions, { event: null, now: at("2026-11-14", "09:30") }).live), ["A"]);
  assert.deepEqual(names(onNow(sessions, { event, now: at("2026-11-14", "09:30") }).live), [], "the event was yesterday");
});
