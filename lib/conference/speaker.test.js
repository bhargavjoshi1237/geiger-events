import assert from "node:assert/strict";
import test from "node:test";

import { speakerProgress, speakerTasks } from "./speaker.js";

const speaker = (config = {}, status = "Invited", coverUrl = "") => ({ id: "s", status, coverUrl, config });
const done = (record, files) => speakerTasks(record, files).filter((t) => t.done).map((t) => t.key);

test("the checklist follows what was really sent", () => {
  assert.deepEqual(done(speaker()), []);
  assert.deepEqual(done(speaker({ bio: " ", avNone: true, availability: "Mornings" }, "Confirmed", "https://x/a.png")), ["reply", "photo", "av", "availability"]);
});

test("slides count only once the file has arrived", () => {
  assert.deepEqual(done(speaker(), [{ purpose: "slides", ready_at: null }, { purpose: "other", ready_at: "2027-01-01" }]), []);
  assert.deepEqual(done(speaker(), [{ purpose: "slides", ready_at: "2027-01-01" }]), ["slides"]);
});

test("the state says what the team should do next", () => {
  const state = (record, link, today = "2027-01-01") => speakerProgress({ record, link, today }).state;
  assert.equal(state(speaker(), null), "Not sent");
  assert.equal(state(speaker(), { sent_at: "x" }), "Sent");
  assert.equal(state(speaker({ bio: "Hi" }), { sent_at: "x", opened_at: "x" }), "In progress");
  assert.equal(state(speaker({ deadline: "2026-12-31" }), { sent_at: "x" }), "Overdue");
  assert.equal(state(speaker({}, "Declined"), { sent_at: "x" }), "Declined");
  assert.equal(state(speaker(), { sent_at: "x", revoked_at: "y" }), "Link off");
});
