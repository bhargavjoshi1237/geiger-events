import test from "node:test";
import assert from "node:assert/strict";

import { apiSeatFields, seatFields, seatNotes, withOrderSeats } from "./seat_fields.js";

const f12 = { section: "A", row: "F", seat: "12" };
const f13 = { section: "A", row: "F", seat: "13" };

test("a seated order carries its seats and one label", () => {
  assert.deepEqual(seatFields([f12, f13]), { seats: [f12, f13], seatLabel: "Sec A · Row F · Seats 12, 13" });
});

test("no seats, or a value that isn't a list, gives an empty list and label", () => {
  for (const value of [undefined, null, [], "A12"]) assert.deepEqual(seatFields(value), { seats: [], seatLabel: "" });
});

test("orders take their own seats and orders without any stay empty", () => {
  const byOrder = new Map([["o1", { seats: [f12], label: "ignored" }]]);
  assert.deepEqual(withOrderSeats([{ id: "o1", total: 5 }, { id: "o2" }], byOrder), [
    { id: "o1", total: 5, seats: [f12], seatLabel: "Sec A · Row F · Seat 12" },
    { id: "o2", seats: [], seatLabel: "" },
  ]);
});

test("a failed seat read leaves the seats out instead of failing the list", () => {
  assert.deepEqual(withOrderSeats([{ id: "o1" }], null), [{ id: "o1", seats: [], seatLabel: "" }]);
});

test("the order id can come from another field", () => {
  const byOrder = new Map([["o1", { seats: [f12] }]]);
  assert.equal(withOrderSeats([{ orderId: "o1" }], byOrder, (r) => r.orderId)[0].seatLabel, "Sec A · Row F · Seat 12");
});

test("notes name their seats only when it's some of them", () => {
  const pillar = "Restricted view: Pillar on the left";
  assert.deepEqual(seatNotes([f12, f13]), []);
  assert.deepEqual(seatNotes([{ ...f12, note: pillar }, { ...f13, note: pillar }]), [pillar]);
  assert.deepEqual(seatNotes([{ ...f12, note: pillar }, f13]), [`${pillar} (Sec A · Row F · Seat 12)`]);
  assert.deepEqual(seatNotes(null), []);
});

test("the developer API's seats stay as documented, without notes", () => {
  assert.deepEqual(apiSeatFields([{ ...f12, note: "Extra legroom" }]).seats, [f12]);
});

test("the developer API gets the same fields in snake_case", () => {
  assert.deepEqual(apiSeatFields([{ section: "A", row: "F", seat: "12" }]), {
    seats: [{ section: "A", row: "F", seat: "12" }],
    seat_label: "Sec A · Row F · Seat 12",
  });
  assert.deepEqual(apiSeatFields(null), { seats: [], seat_label: "" });
});
