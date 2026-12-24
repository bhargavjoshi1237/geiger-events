import assert from "node:assert/strict";
import { test } from "node:test";

import { firstStep, stepDelay, stepNow } from "./timing.js";

const now = new Date("2027-03-01T10:00:00Z");
const day = 86_400_000;
const drip = { trigger: "registration", steps: [{ id: "a", delayDays: 0 }, { id: "b", delayDays: 2 }, { id: "c", delayDays: 1, delayHours: 6 }] };
const dated = { trigger: "date", steps: [{ id: "thanks", when: "after", delayDays: 1 }, { id: "week", when: "before", delayDays: 7 }, { id: "eve", when: "before", delayDays: 1 }] };
const start = new Date("2027-03-10T18:00:00Z");

test("delays add days and hours and ignore nonsense", () => {
  assert.equal(stepDelay({ delayDays: 1, delayHours: 6 }), 30 * 3_600_000);
  assert.equal(stepDelay({ delayDays: -3, delayHours: "x" }), 0);
  assert.equal(stepDelay({}), 0);
});

test("a drip starts at its first delay and counts each wait from the last send", () => {
  assert.deepEqual(firstStep(drip, { now }), { index: 0, at: now });
  const first = stepNow(drip, 0, { now });
  assert.equal(first.send.id, "a");
  assert.equal(first.next.at - now, 2 * day);
  // Three days late: the step after it still waits its full time.
  const late = new Date(now.getTime() + 5 * day);
  const second = stepNow(drip, 1, { now: late });
  assert.equal(second.send.id, "b");
  assert.equal(second.next.at - late, 30 * 3_600_000);
});

test("a drip ends after its last step, also when steps were removed meanwhile", () => {
  assert.equal(stepNow(drip, 2, { now }).next, null);
  assert.deepEqual(stepNow(drip, 3, { now }), { done: true });
  assert.equal(firstStep({ steps: [] }, { now }), null);
});

test("a date sequence runs in time order, whatever order it was written in", () => {
  assert.deepEqual(firstStep(dated, { now, eventStart: start }), { index: 0, at: new Date("2027-03-03T18:00:00Z") });
  const sent = stepNow(dated, 0, { now: new Date("2027-03-03T18:00:30Z"), eventStart: start });
  assert.equal(sent.send.id, "week");
  assert.equal(sent.next.at.toISOString(), "2027-03-09T18:00:00.000Z");
});

test("someone who joins late only gets what is still ahead", () => {
  const joined = new Date("2027-03-05T00:00:00Z");
  assert.equal(firstStep(dated, { now: joined, eventStart: start }).index, 1);
  assert.equal(firstStep(dated, { now: new Date("2027-03-20T00:00:00Z"), eventStart: start }), null);
});

test("when the event moves, a waiting message moves with it", () => {
  const moved = new Date("2027-03-20T18:00:00Z");
  assert.deepEqual(stepNow(dated, 0, { now: new Date("2027-03-04T00:00:00Z"), eventStart: moved }), { wait: new Date("2027-03-13T18:00:00Z") });
});

test("a message whose moment is long gone is skipped, not sent", () => {
  const after = stepNow(dated, 1, { now: new Date("2027-03-10T19:00:00Z"), eventStart: start });
  assert.equal(after.skip, true);
  assert.equal(after.next.index, 2);
  assert.equal(stepNow(dated, 0, { now: new Date("2027-03-05T00:00:00Z"), eventStart: start }).skip, true);
  assert.deepEqual(stepNow(dated, 0, { now, eventStart: null }), { done: true });
});
