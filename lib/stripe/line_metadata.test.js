import test from "node:test";
import assert from "node:assert/strict";

import { packSeats, unpackLines } from "./line_metadata.js";
import { unpackMetadata } from "./metadata_chunks.js";

const uuid = (n) => `9b2f6c1e-7a54-4d0b-8c3a-${String(n).padStart(12, "0")}`;
const line = (ticket, name, price, from, qty) => ({
  ticketId: uuid(ticket),
  name,
  price,
  unit: price * 0.9,
  qty,
  seatIds: Array.from({ length: qty }, (_, i) => uuid(from + i)),
});

test("a mixed order of 50 seats fits and comes back whole", () => {
  const lines = [
    line(901, "Orchestra stalls, adult (18 and over)", 145.5, 0, 20),
    line(902, "Orchestra stalls, Kind & Schüler 🎟️", 72.75, 20, 18),
    line(903, "Orchestra stalls, senior", 99, 38, 11),
    line(904, "Carer", 0, 49, 1),
  ];
  const packed = packSeats(lines.flatMap((l) => l.seatIds).reverse(), lines);
  assert.ok(Object.values(packed).every((value) => value.length <= 500));
  // The seats of an ordinary 50-seat order take five of the 44 keys; the lines may add only a couple.
  assert.ok(Object.keys(packed).length <= 7, `${Object.keys(packed).length} keys`);
  assert.deepEqual(unpackLines(packed), lines.map(({ unit: _unit, ...rest }) => rest));
  assert.deepEqual([...unpackMetadata(packed, "seatIds")].sort(), lines.flatMap((l) => l.seatIds).sort());
  // No seat id is sent twice.
  assert.equal(Object.values(packed).join("").split(uuid(7)).length, 2);
});

test("an order of one ticket type carries only its seats", () => {
  const packed = packSeats([uuid(1), uuid(2)]);
  assert.deepEqual(Object.keys(packed), ["seatIds"]);
  assert.equal(unpackLines(packed), null);
  assert.deepEqual(packSeats(undefined), { seatIds: "" });
  assert.equal(unpackLines({}), null);
});

test("lines that can't fit are refused instead of cut short", () => {
  assert.equal(packSeats([], [line(1, "x".repeat(8000), 5, 0, 1), line(2, "Child", 5, 1, 1)]), null);
});
