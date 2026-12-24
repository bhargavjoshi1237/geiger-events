import test from "node:test";
import assert from "node:assert/strict";

import { abVariant, abWinner, afterSend, isTooLate, scheduleTime, scheduleVerdict, variantContent } from "./rules.js";

const now = new Date("2026-12-24T12:00:00Z");
const hours = (n) => new Date(now.getTime() + n * 3_600_000);

test("an email is tried again with growing gaps, then given up on", () => {
  assert.equal(afterSend({ ok: true, providerId: "p" }, { now }).status, "sent");
  assert.deepEqual(afterSend({ ok: false, error: "HTTP 500", uncertain: true }, { attempts: 2, now }), { status: "queued", reason: "HTTP 500", send_after: hours(4 / 60).toISOString() });
  assert.equal(afterSend({ ok: false, error: "x" }, { attempts: 5, now }).status, "failed");
  assert.deepEqual(afterSend({ ok: false, skip: "no_device" }), { status: "skipped", reason: "no_device" });
});

test("a text that may have gone out is never repeated", () => {
  assert.equal(afterSend({ ok: false, error: "timeout", uncertain: true }, { channel: "sms", now }).status, "failed");
  assert.equal(afterSend({ ok: false, error: "busy" }, { channel: "sms", now }).status, "queued");
  assert.equal(afterSend({ ok: false, error: "bad number", permanent: true }, { channel: "email", now }).status, "failed");
});

test("old news is dropped, a newsletter may wait", () => {
  const row = { attempts: 1, send_after: hours(-50).toISOString() };
  assert.equal(isTooLate({ ...row, source: "workflow" }, now), true);
  assert.equal(isTooLate({ ...row, source: "sequence" }, now), false);
  assert.equal(isTooLate({ ...row, source: "campaign" }, now), false);
});

test("the A/B split is stable per person and close to the share asked for", () => {
  assert.equal(abVariant("c", "a@x.test", 50), abVariant("c", "a@x.test", 50));
  const people = Array.from({ length: 4000 }, (_, i) => `person${i}@x.test`);
  const a = people.filter((p) => abVariant("campaign", p, 70) === "A").length / people.length;
  assert.ok(a > 0.66 && a < 0.74, `share was ${a}`);
});

test("version B changes only what was written for it", () => {
  const content = { subject: "A", body: "Body", blocks: [{ type: "text", text: "Body" }] };
  assert.equal(variantContent(content, { enabled: true, variantB: { subject: "B" } }, "B").blocks.length, 1);
  assert.deepEqual(variantContent(content, { enabled: true, variantB: { body: "Other" } }, "B"), { subject: "A", body: "Other", blocks: [] });
  assert.equal(variantContent(content, { enabled: false, variantB: { subject: "B" } }, "B").subject, "A");
  assert.equal(abWinner([{ variant: "A", sent: 10, opened: 4 }, { variant: "B", sent: 10, opened: 6 }]), "B");
  assert.equal(abWinner([{ variant: "A", sent: 10, opened: 4 }]), null);
});

test("a reminder follows its event when the event moves", () => {
  const schedule = { mode: "before_event", minutes: 120 };
  assert.equal(scheduleTime(schedule, hours(5)).toISOString(), hours(3).toISOString());
  const event = { status: "Published" };
  assert.deepEqual(scheduleVerdict({ schedule, event, eventStart: hours(5), now }), { wait: hours(3) });
  assert.deepEqual(scheduleVerdict({ schedule, event, eventStart: hours(1), now }), { start: hours(-1) });
  assert.match(scheduleVerdict({ schedule, event, eventStart: hours(-1), now }).stop, /already started/);
  assert.match(scheduleVerdict({ schedule, event: { status: "Cancelled" }, eventStart: hours(1), now }).stop, /cancelled/);
});

test("a send time missed by days is held back instead of going out late", () => {
  assert.deepEqual(scheduleVerdict({ schedule: { mode: "at" }, scheduledAt: hours(-1).toISOString(), now }), { start: hours(-1) });
  assert.match(scheduleVerdict({ schedule: { mode: "at" }, scheduledAt: hours(-72).toISOString(), now }).stop, /two days/);
});
