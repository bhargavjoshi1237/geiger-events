import test from "node:test";
import assert from "node:assert/strict";

import { hasStock, orderTotal, salesClosed } from "./sale_checks.js";

test("a free ticket with a paid add-on or a donation is still a paid order", () => {
  assert.equal(orderTotal({ unitPrice: 0, addonUnit: 12.5, qty: 2 }).total, 25);
  assert.equal(orderTotal({ unitPrice: 0, qty: 1, donation: 5 }).total, 5);
  assert.equal(orderTotal({ unitPrice: 0, qty: 3 }).total, 0);
});

test("discounts stop at the subtotal and leave the donation whole", () => {
  assert.deepEqual(orderTotal({ unitPrice: 10, qty: 2, discount: 15, group: 15, donation: 5 }), {
    subtotal: 20,
    off: 20,
    total: 5,
  });
});

test("event capacity counts the overbook buffer and held-back seats", () => {
  const event = {
    capacity: 100,
    capacityBuffer: 5,
    sold: 98,
    ticketRules: { reservedSeating: true },
    reserved: { a: { qty: 4 } },
  };
  assert.equal(hasStock(event, { qty: 3 }), true);
  assert.equal(hasStock(event, { qty: 4 }), false);
  assert.equal(hasStock({ capacity: 0, sold: 9999 }, { qty: 50 }), true);
});

test("a ticket and every ticket in a bundle need room", () => {
  const event = {
    tickets: [{ id: "a", qty: 10 }, { id: "b", qty: 0 }],
    ticketSold: { a: 8 },
    ticketRules: { bundles: true },
    bundles: [{ id: "x", items: [{ ticketId: "a", qty: 2 }, { ticketId: "b", qty: 1 }] }],
  };
  assert.equal(hasStock(event, { ticketId: "a", qty: 2 }), true);
  assert.equal(hasStock(event, { ticketId: "a", qty: 3 }), false);
  assert.equal(hasStock(event, { ticketId: "b", qty: 500 }), true);
  assert.equal(hasStock(event, { bundleId: "x", qty: 1 }), true);
  assert.equal(hasStock(event, { bundleId: "x", qty: 2 }), false);
});

test("only the organiser's closing statuses stop sales", () => {
  for (const status of ["Ended", "Sold out", "Draft"]) assert.notEqual(salesClosed({ status }), "");
  for (const status of ["On Sale", "Scheduled", undefined]) assert.equal(salesClosed({ status }), "");
});
