import test from "node:test";
import assert from "node:assert/strict";

import { accessProblem, hasStock, orderLimit, orderTotal, releaseProblem, salesClosed } from "./sale_checks.js";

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

test("an averaged price loses no cents", () => {
  // Three tickets for 100.01 average 33.34, and three times that is 100.02.
  assert.equal(orderTotal({ unitPrice: 33.34, ticketSubtotal: 100.01, addonUnit: 1.5, qty: 3 }).total, 104.51);
});

test("a discount bigger than a mixed order's own subtotal lands where buy_ticket does", () => {
  // Tickets 65, a time slot that takes 2 off each of two seats, 65 off, 5 donated.
  const order = { ticketSubtotal: 65, addonUnit: -2, qty: 2, discount: 65, donation: 5 };
  assert.equal(orderTotal({ ...order, mixed: true }).total, 1);
  assert.equal(orderTotal(order).total, 5);
  assert.equal(orderTotal({ ...order, mixed: true, donation: 0 }).total, 0);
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

test("every line of a mixed order needs room, and together they need room in the event", () => {
  const event = { capacity: 20, sold: 15, tickets: [{ id: "a", qty: 10 }, { id: "c", qty: 3 }], ticketSold: { a: 2, c: 2 } };
  const lines = (a, c) => [{ ticketId: "a", qty: a }, { ticketId: "c", qty: c }];
  assert.equal(hasStock(event, { qty: 3, lines: lines(2, 1) }), true);
  assert.equal(hasStock(event, { qty: 3, lines: lines(1, 2) }), false);
  assert.equal(hasStock(event, { qty: 6, lines: lines(5, 1) }), false);
});

test("the order limit is the smallest among its tickets", () => {
  const event = { ticketRules: { groupPurchase: true }, groupPurchase: { minSeats: 5, maxSeats: 30, eligibleTickets: ["a"] } };
  assert.equal(orderLimit(event, ["a"]), 30);
  assert.equal(orderLimit(event, ["a", "c"]), 10);
});

test("one access code has to open every gated ticket", () => {
  const event = {
    ticketRules: { accessCode: true },
    accessCodes: [{ code: "ALL", ticketIds: ["a", "b"] }, { code: "ONE", ticketIds: ["a"] }],
  };
  assert.equal(accessProblem(event, ["a", "b", "c"], "all"), "");
  assert.equal(accessProblem(event, ["c"], ""), "");
  assert.match(accessProblem(event, ["a", "b"], "ONE"), /every ticket in this order/);
  assert.equal(accessProblem(event, ["b"], "ONE"), "This ticket needs an access code.");
});

test("each line has to fit the waves on sale", () => {
  const event = {
    tickets: [{ id: "a", qty: 0 }, { id: "c", releases: [{ id: "w1", qty: 5, startMode: "now" }, { id: "w2", qty: 5, startMode: "manual", released: false }] }],
    ticketSold: { c: 3 },
  };
  const lines = (c) => [{ ticketId: "a", name: "Adult", qty: 9 }, { ticketId: "c", name: "Child", qty: c }];
  assert.equal(releaseProblem(event, lines(2)), "");
  assert.match(releaseProblem(event, lines(3)), /^This wave of Child tickets is sold out/);
  assert.match(releaseProblem(event, [{ ticketId: "c", qty: 3 }]), /^This wave is sold out/);
  assert.equal(releaseProblem(event, [{ ticketId: null, qty: 3 }]), "");
});

test("only the organiser's closing statuses stop sales", () => {
  for (const status of ["Ended", "Sold out", "Draft"]) assert.notEqual(salesClosed({ status }), "");
  for (const status of ["On Sale", "Scheduled", undefined]) assert.equal(salesClosed({ status }), "");
});
