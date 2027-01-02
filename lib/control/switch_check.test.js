import test from "node:test";
import assert from "node:assert/strict";

import { switchProblem } from "./switch_check.js";

const sequence = { store: "campaigns", module: "sequence" };
const poll = { store: "community", module: "poll" };
const announcement = { store: "community", module: "announcement" };

test("a sequence needs its steps written before it can be switched on", () => {
  assert.equal(switchProblem(sequence, null, { active: true, config: { steps: [] } }), "Add a step.");
  assert.equal(switchProblem(sequence, null, { active: false, config: { steps: [] } }), "");
  const written = { trigger: "registration", steps: [{ channel: "email", subject: "Hi", body: "Welcome" }] };
  assert.equal(switchProblem(sequence, { active: true, activated_at: null }, { active: true, config: written }), "Sending isn't available yet.");
  // One that already runs can still be renamed.
  assert.equal(switchProblem(sequence, { active: true, activated_at: "2026-12-24" }, { active: true, config: { steps: [] } }), "");
});

test("a poll needs two options, and an announcement a message", () => {
  assert.match(switchProblem(poll, { status: "Draft" }, { status: "Live", name: "Q", config: { options: ["A"] } }), /two options/);
  assert.equal(switchProblem(poll, { status: "Draft" }, { status: "Live", name: "Q", config: { options: ["A", "B"] } }), "");
  assert.equal(switchProblem(announcement, null, { status: "Sent", config: { body: " " } }), "Write the message.");
  assert.equal(switchProblem(announcement, null, { status: "Sent", config: { body: "Doors open" } }), "");
  assert.match(switchProblem(announcement, null, { status: "Scheduled", config: { body: "Hi" } }), /Pick a time/);
});
