import { test } from "node:test";
import assert from "node:assert/strict";

import { linesFromSeats, linesName, orderLines, splitByLine } from "./lines.js";

test("an ordinary order is one line", () => {
  assert.deepEqual(orderLines({ ticket_name: "Adult", ticket_price: "45", quantity: 2, metadata: { tierId: "t1" } }), [
    { ticketId: "t1", name: "Adult", qty: 2, price: 45, unit: 45 },
  ]);
  assert.equal(orderLines({}).at(0).ticketId, null);
});

test("a mixed order keeps each ticket's own price", () => {
  const lines = orderLines({ quantity: 3, metadata: { lines: [{ ticketId: "a", name: "Adult", qty: 2, price: 45, unit: 40.5 }, { ticketId: "c", name: "Child", qty: 1, price: 20 }] } });
  assert.deepEqual(lines.map((l) => [l.ticketId, l.qty, l.unit]), [["a", 2, 40.5], ["c", 1, 20]]);
  assert.equal(linesName(lines), "2 × Adult, 1 × Child");
  assert.equal(linesName(lines.slice(0, 1)), "Adult");
});

test("seats become lines in the event's ticket order", () => {
  const tickets = [{ id: "a", name: "Adult", price: 45 }, { id: "c", name: "Child", price: 20 }];
  assert.deepEqual(linesFromSeats(["1", "2", "3"], { 1: "c", 2: "a", 3: "c" }, tickets), [
    { ticketId: "a", name: "Adult", qty: 1, price: 45, seatIds: ["2"] },
    { ticketId: "c", name: "Child", qty: 2, price: 20, seatIds: ["1", "3"] },
  ]);
});

test("money split by line always adds back up", () => {
  const lines = [{ qty: 2, unit: 45 }, { qty: 1, unit: 20 }];
  assert.deepEqual(splitByLine(lines, 110), [90, 20]);
  const odd = splitByLine([{ qty: 1, unit: 10 }, { qty: 1, unit: 10 }, { qty: 1, unit: 10 }], 10);
  assert.equal(Math.round(odd.reduce((a, b) => a + b, 0) * 100), 1000);
  assert.deepEqual(splitByLine([{ qty: 1, unit: 0 }, { qty: 3, unit: 0 }], 4), [1, 3]);
});
