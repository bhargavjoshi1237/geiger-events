import assert from "node:assert/strict";
import test from "node:test";

import { codeReach, reachLabel, withCode } from "./discount_tickets.js";
import { couponAppliesToTicket } from "./discount_rules.js";

const TICKETS = [{ id: "a", name: "Adult", discountIds: ["x"] }, { id: "b", name: "Child" }];

test("the label says how many tickets take the code", () => {
  assert.equal(reachLabel(TICKETS, "x"), "On 1 of 2 tickets");
  assert.equal(reachLabel(TICKETS, "y"), "Not on any ticket");
  assert.equal(reachLabel(withCode(TICKETS, "x", true), "x"), "On all 2 tickets");
  assert.equal(reachLabel([TICKETS[0]], "x"), "On your ticket");
  assert.equal(reachLabel(undefined, "x"), "No tickets yet");
});

test("switching a code on puts it on every ticket once, and checkout then takes it there", () => {
  const on = withCode(TICKETS, "x", true);
  assert.deepEqual(on.map((t) => t.discountIds), [["x"], ["x"]]);
  assert.ok(on.every((ticket) => couponAppliesToTicket(ticket, "x")));
  assert.equal(on[1].name, "Child");
});

test("switching it off leaves the other codes", () => {
  const off = withCode([{ id: "a", discountIds: ["x", "y"] }], "x", false);
  assert.deepEqual(off[0].discountIds, ["y"]);
  assert.equal(codeReach(off, "x"), 0);
});
