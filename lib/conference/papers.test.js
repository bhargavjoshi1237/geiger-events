import assert from "node:assert/strict";
import test from "node:test";

import { authorStatus, averageScore, callIsOpen, callOf, canEditPaper, reviewItem } from "./papers.js";

test("the average counts only the scores that are in", () => {
  assert.equal(averageScore([]), null);
  assert.equal(averageScore([{ score: null }, { score: 0 }]), null);
  assert.equal(averageScore([{ score: 5 }, { score: 4 }, { score: 4 }, { score: null }]), 4.3);
});

test("a reviewer never sees the author's address, the decision or anyone else's score", () => {
  const paper = { name: "T", status: "Rejected", config: { authorName: "Ada", email: "ada@x.test", decision: "Rejected", decisionNote: "Too long", score: "2", reviewerNotes: "Weak" } };
  const seen = reviewItem({ id: "r1", score: 4, comment: "Good" }, paper);
  assert.equal(seen.score, 4);
  assert.equal(seen.closed, true);
  assert.doesNotMatch(JSON.stringify(seen), /ada@x\.test|Rejected|Too long|Weak/);
  assert.equal(reviewItem({ id: "r1" }, { name: "T", status: "Under review", config: {} }).closed, false);
});

test("a call closes at the end of its last day", () => {
  const call = callOf({ metadata: { callForPapers: { open: true, closesOn: "2027-02-10" } } });
  assert.equal(callIsOpen(call, "2027-02-10"), true);
  assert.equal(callIsOpen(call, "2027-02-11"), false);
  assert.equal(callIsOpen({ ...call, open: false }, "2027-02-01"), false);
  assert.equal(callIsOpen(callOf({}), "2027-02-01"), false);
});

test("an author sees a decision only after it was sent", () => {
  assert.equal(authorStatus({ status: "Rejected", config: {} }), "In review");
  assert.equal(authorStatus({ status: "Rejected", config: { decision: "Rejected" } }), "Rejected");
  assert.equal(authorStatus({ status: "Withdrawn", config: { decision: "Accepted" } }), "Withdrawn");
});

test("a proposal can be changed only while the call is open and nothing is decided", () => {
  const call = { open: true, closesOn: "" };
  assert.equal(canEditPaper({ status: "Under review", config: {} }, call, "2027-01-01"), true);
  assert.equal(canEditPaper({ status: "Accepted", config: { decision: "Accepted" } }, call, "2027-01-01"), false);
  assert.equal(canEditPaper({ status: "Submitted", config: {} }, { open: false }, "2027-01-01"), false);
});
