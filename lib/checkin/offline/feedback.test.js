import test from "node:test";
import assert from "node:assert/strict";
import { describeOutcome } from "./feedback.js";

const seatLabel = "Sec A · Row F · Seat 12";

test("a guest let in, online or offline, shows where they sit", () => {
  assert.equal(describeOutcome({ kind: "success", name: "Ada", seatLabel }).seat, seatLabel);
  assert.equal(describeOutcome({ kind: "success", name: "Ada", offline: true, stored: true, seatLabel }).seat, seatLabel);
  assert.equal(describeOutcome({ kind: "success", name: "Ada", paymentDue: true, seatLabel }).seat, seatLabel);
  assert.equal(describeOutcome({ kind: "success", name: "Ada" }).seat, "");
});

test("a guest already inside shows their seat, but a used ticket that can't re-enter doesn't", () => {
  assert.equal(describeOutcome({ kind: "already", reason: "inside", name: "Ada", seatLabel }).seat, seatLabel);
  assert.equal(describeOutcome({ kind: "already", reason: "no_reentry", name: "Ada", seatLabel }).seat, "");
});

test("a refused ticket never points anyone to a seat", () => {
  for (const kind of ["blocked", "capacity", "error"]) {
    assert.ok(!describeOutcome({ kind, reason: "cancelled", name: "Ada", seatLabel }).seat);
  }
});
