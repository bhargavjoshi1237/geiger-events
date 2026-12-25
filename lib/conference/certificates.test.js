import assert from "node:assert/strict";
import test from "node:test";

import { certificateBlocks, earned } from "./certificates.js";

const sessions = [{ id: "a", config: { creditHours: 1.5 } }, { id: "b", config: { creditHours: "0.5" } }, { id: "c", config: {} }];
const people = [{ email: "one@x.test", name: "One", sessions: ["a", "b"] }, { email: "two@x.test", name: "", sessions: ["b"] }, { email: "three@x.test", name: "Three", sessions: ["gone"] }];
const who = (config) => earned({ config }, people, sessions).map((p) => [p.email, p.hours]);

test("the whole event counts for everyone at the door", () => {
  assert.deepEqual(who({ creditHours: 6 }), [["one@x.test", 6], ["two@x.test", 6], ["three@x.test", 6]]);
});

test("chosen sessions: at least one, or all of them", () => {
  assert.deepEqual(who({ rule: "any", sessionIds: ["b"] }).map((p) => p[0]), ["one@x.test", "two@x.test"]);
  assert.deepEqual(who({ rule: "all", sessionIds: ["a", "b"] }).map((p) => p[0]), ["one@x.test"]);
  assert.deepEqual(who({ rule: "all", sessionIds: ["deleted"] }), []);
});

test("credit hours add up over the sessions someone was scanned into", () => {
  assert.deepEqual(who({ rule: "hours", minHours: 2 }), [["one@x.test", 2]]);
  assert.deepEqual(who({ rule: "hours" }), [["one@x.test", 2], ["two@x.test", 0.5]]);
});

test("the certificate names its holder, hours and code", () => {
  const out = JSON.stringify(certificateBlocks({ title: "CEU", holder: "One", hours: 1, eventName: "Summit", issuedAt: "2027-01-02T10:00:00Z", code: "AAAA-BBBB-CCCC", url: "u" }));
  for (const part of ["One", "1 credit hour", "Summit", "AAAA-BBBB-CCCC", "2 January 2027"]) assert.ok(out.includes(part), part);
});
