import test from "node:test";
import assert from "node:assert/strict";

import { seatSummary } from "./seat_labels.js";

test("seats in one row share a line, in number order", () => {
  const seats = [
    { section: "A", row: "F", seat: "13" },
    { section: "A", row: "F", seat: "2" },
  ];
  assert.equal(seatSummary(seats), "Sec A · Row F · Seats 2, 13");
});

test("a single seat is singular and rows are separated", () => {
  const seats = [
    { section: "B", row: "A", seat: "1" },
    { section: "A", row: "F", seat: "12" },
  ];
  assert.equal(seatSummary(seats), "Sec A · Row F · Seat 12; Sec B · Row A · Seat 1");
});

test("missing parts are left out and no seats means no label", () => {
  assert.equal(seatSummary([{ section: "Balcony", row: "", seat: "4" }]), "Sec Balcony · Seat 4");
  assert.equal(seatSummary([]), "");
  assert.equal(seatSummary(null), "");
});
