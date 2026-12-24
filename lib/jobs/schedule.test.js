import assert from "node:assert/strict";
import test from "node:test";

import { dueJobs, isDue } from "./schedule.js";

const now = Date.parse("2026-12-24T10:00:00Z");
const ago = (seconds) => new Date(now - seconds * 1000).toISOString();
const minute = { key: "minute", everyMinutes: 1 };
const daily = { key: "daily", everyMinutes: 1440 };

test("a job that never ran is due", () => {
  assert.equal(isDue(minute, undefined, now), true);
});

test("a call that comes twice in the same minute runs a job once", () => {
  assert.equal(isDue(minute, { key: "minute", last_started_at: ago(5) }, now), false);
});

test("a scheduler that ticks a few seconds early doesn't skip a minute", () => {
  assert.equal(isDue(minute, { key: "minute", last_started_at: ago(52) }, now), true);
});

test("a job still running is left alone until its lease ends", () => {
  assert.equal(isDue(minute, { last_started_at: ago(90), lease_until: new Date(now + 30_000).toISOString() }, now), false);
  assert.equal(isDue(minute, { last_started_at: ago(300), lease_until: ago(180) }, now), true);
});

test("after an outage everything late runs once, the most overdue first", () => {
  const states = [
    { key: "minute", last_started_at: ago(3 * 3600) },
    { key: "daily", last_started_at: ago(30 * 3600) },
  ];
  assert.deepEqual(dueJobs([daily, minute], states, now).map((j) => j.key), ["minute", "daily"]);
});

test("jobs that aren't due are left out", () => {
  assert.deepEqual(dueJobs([daily, minute], [{ key: "daily", last_started_at: ago(3600) }, { key: "minute", last_started_at: ago(61) }], now).map((j) => j.key), ["minute"]);
});
