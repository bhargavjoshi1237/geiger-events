import test from "node:test";
import assert from "node:assert/strict";

import { nextAsk, onMyClock, waitingRoom } from "./waiting_room.js";

const event = (cfg, timezone = "America/New_York") => ({ timezone, waitingRoom: { enabled: true, ...cfg } });

test("the start is read in the event's own time zone, and the room opens before it", () => {
  const room = waitingRoom(event({ startsAt: "2026-12-30T10:00", openMinutes: 45 }));
  assert.equal(room.startsAt.toISOString(), "2026-12-30T15:00:00.000Z");
  assert.equal(room.opensAt.toISOString(), "2026-12-30T14:15:00.000Z");
});

test("missing and odd settings fall back to safe ones", () => {
  assert.deepEqual(waitingRoom({}), { on: false, startsAt: null, opensAt: null, atOnce: 50, minutes: 10, message: "" });
  const odd = waitingRoom(event({ startsAt: "2026-12-30", atOnce: 0, minutes: 500, openMinutes: "x", message: `  ${"a".repeat(600)}` }));
  assert.deepEqual([odd.startsAt, odd.atOnce, odd.minutes, odd.message.length], [null, 1, 30, 500]);
  assert.equal(waitingRoom({ waitingRoom: { enabled: "true" } }).on, false);
});

test("a page asks more often near the front, and never waits long enough to lose its place", () => {
  const now = "2026-12-30T15:00:00.000Z";
  const ask = (answer, jitter = 0) => nextAsk({ now, ...answer }, { jitter });
  assert.deepEqual([10, 500, 5000].map((ahead) => ask({ state: "waiting", ahead })), [5000, 10_000, 20_000]);
  assert.equal(ask({ state: "before", startsAt: "2026-12-30T15:00:10.000Z" }), 10_000);
  assert.equal(ask({ state: "before", startsAt: "2026-12-30T14:59:00.000Z" }), 2000);
  assert.equal(ask({ state: "early", opensAt: "2026-12-30T18:00:00.000Z" }), 45_000);
  for (const state of ["early", "before", "waiting", "in"]) {
    const longest = ask({ state, ahead: 1e6, startsAt: "2027-01-01T00:00:00Z", opensAt: "2027-01-01T00:00:00Z" }, 1);
    assert.ok(longest <= 60_000, `${state} ${longest}`);
  }
});

test("a turn ends at the right moment on a computer whose clock is wrong", () => {
  const answer = { now: "2026-12-30T15:00:00.000Z" };
  assert.equal(onMyClock("2026-12-30T15:10:00.000Z", answer, 1000), 1000 + 600_000);
});
