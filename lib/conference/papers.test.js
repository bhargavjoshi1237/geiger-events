import assert from "node:assert/strict";
import test from "node:test";

import { authorStatus, callIsOpen, callOf, canEditPaper } from "./papers.js";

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
