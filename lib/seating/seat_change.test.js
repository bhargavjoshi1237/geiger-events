import test from "node:test";
import assert from "node:assert/strict";

import { spreadRefund } from "../orders/plan_rules.js";
import { movesText, planSeatChange, seatChangeTerms, taxAfter } from "./seat_change.js";

const now = new Date("2026-12-25T12:00:00Z");
const TICKETS = [{ id: "std", name: "Standard", price: 60 }, { id: "vip", name: "VIP", price: 100 }, { id: "kid", name: "Child", price: 25 }];
const event = (changes = {}, over = {}) => ({ date: "2027-01-10", time: "19:30", timezone: "Europe/London", tickets: TICKETS, seating: { seatMapId: "m", changes: { enabled: true, ...changes } }, ...over });
const order = (over = {}) => ({ status: "confirmed", total: 120, refunded_total: 0, quantity: 2, ticket_name: "Standard", ticket_price: 60, metadata: { tierId: "std" }, ...over });
const old = (n, over = {}) => ({ assignmentId: `a${n}`, seatId: `s${n}`, label: `Row A · Seat ${n}`, ticketId: "std", paid: 60, ...over });
const seat = (n, ...ticketIds) => ({ seatId: `n${n}`, label: `Row F · Seat ${n}`, ticketIds });
const plan = (from, to, { changes, picked, sold, seats } = {}) => planSeatChange(event(changes), order(sold), { from, to, picked, seats });

test("changes are off until the organiser turns them on, and stop before the event", () => {
  assert.equal(seatChangeTerms(event({ enabled: false }), order(), { now }).allowed, false);
  assert.equal(seatChangeTerms(event(), order(), { now }).allowed, true);
  assert.match(seatChangeTerms(event({ cutoffDays: 20 }), order(), { now }).reason, /too close/);
  assert.match(seatChangeTerms(event({ cutoffDays: 0 }, { date: "2026-12-24" }), order(), { now }).reason, /has started/);
});

test("closed orders and shared payments are left to the organiser", () => {
  assert.equal(seatChangeTerms(event(), order({ refunded_total: 120 }), { now }).allowed, false);
  for (const metadata of [{ plan: {} }, { bundle: {} }, { group: { id: "g" } }, { charge: { currency: "eur" } }]) {
    assert.match(seatChangeTerms(event(), order({ metadata }), { now }).reason, /contact the organiser/);
  }
});

test("a dearer seat costs the difference, and the order then mixes tickets", () => {
  const res = plan([old(1)], [seat(1, "vip")]);
  assert.equal(res.difference, 40);
  assert.deepEqual(res.moves.map(({ ticketId, diff, paid }) => ({ ticketId, diff, paid })), [{ ticketId: "vip", diff: 40, paid: 100 }]);
  assert.deepEqual(res.after, {
    ticketName: "1 × Standard, 1 × VIP",
    ticketPrice: 80,
    metadata: { lines: [{ ticketId: "std", name: "Standard", qty: 1, price: 60, unit: 60 }, { ticketId: "vip", name: "VIP", qty: 1, price: 100, unit: 100 }], tierId: null, unitPaid: 80 },
  });
});

test("moving every seat leaves an ordinary order for the new ticket", () => {
  const res = plan([old(1), old(2)], [seat(1, "vip"), seat(2, "vip")]);
  assert.deepEqual([res.difference, res.after.ticketName, res.after.metadata.tierId, res.after.metadata.lines], [80, "VIP", "vip", null]);
});

test("another seat on the same ticket is free, even after its price went up", () => {
  const res = plan([old(1, { paid: 45 })], [seat(1, "std", "vip")]);
  assert.deepEqual([res.difference, res.moves[0].ticketId, res.moves[0].paid], [0, "std", 45]);
  assert.equal(res.after.metadata.tierId, "std");
});

test("a cheaper seat follows the organiser's choice", () => {
  assert.match(plan([old(1)], [seat(1, "kid")]).error, /costs less/);
  const kept = plan([old(1)], [seat(1, "kid")], { changes: { cheaper: "keep" } });
  assert.deepEqual([kept.difference, kept.moves[0].paid], [0, 60]);
  const back = plan([old(1)], [seat(1, "kid")], { changes: { cheaper: "refund" } });
  assert.deepEqual([back.difference, back.moves[0].paid], [-35, 25]);
});

test("a discounted order gets the same part of the difference back, never more than was paid", () => {
  const changes = { cheaper: "refund" };
  // $100 seat bought with a 50% code.
  const half = { total: 50, quantity: 1, ticket_name: "VIP", ticket_price: 100, metadata: { tierId: "vip", listed: { tickets: 100, addons: 0 } } };
  const back = plan([old(1, { ticketId: "vip", paid: 100 })], [seat(1, "std")], { changes, sold: half });
  assert.equal(back.difference, -20);
  // Moving down again starts from what is left.
  assert.deepEqual([back.moves[0].paid, back.after.ticketPrice, back.after.metadata.unitPaid], [60, 60, 60]);
  const again = plan([old(1)], [seat(1, "kid")], { changes, sold: { ...half, refunded_total: 20, ticket_name: "Standard", ticket_price: 60, metadata: { tierId: "std" } } });
  assert.equal(again.difference, -17.5);
  // One of two seats moves; early bird took 20% off both.
  const two = [old(1, { ticketId: "vip", paid: 100 }), old(2, { ticketId: "vip", paid: 100 })];
  const early = plan([two[0]], [seat(1, "std")], { changes, seats: two, sold: { total: 160, ticket_name: "VIP", ticket_price: 80, metadata: { tierId: "vip" } } });
  assert.deepEqual([early.difference, early.after.metadata.lines.map((l) => l.unit)], [-32, [48, 80]]);
  // Added tax and a gift aren't part of the seat's price.
  const taxed = plan([old(1, { ticketId: "vip", paid: 100 })], [seat(1, "std")], { changes, sold: { ...half, total: 70, metadata: { ...half.metadata, tax: { inclusive: false, amount: 10 }, donation: { amount: 10 } } } });
  assert.equal(taxed.difference, -20);
  const free = plan([old(1, { ticketId: "vip", paid: 100 })], [seat(1, "std")], { changes, sold: { ...half, total: 0 } });
  assert.equal(free.difference, 0);
});

test("without money back, a cheaper seat doesn't pay for a dearer one", () => {
  const to = [seat(1, "kid"), seat(2, "vip")];
  assert.equal(plan([old(1), old(2)], to, { changes: { cheaper: "keep" } }).difference, 40);
  assert.equal(plan([old(1), old(2)], to, { changes: { cheaper: "refund" } }).difference, 5);
});

test("the ticket picked for a seat counts only where that seat sells it", () => {
  assert.equal(plan([old(1)], [seat(1, "std", "vip")], { picked: { n1: "vip" } }).moves[0].ticketId, "vip");
  assert.equal(plan([old(1)], [seat(1, "vip")], { picked: { n1: "kid" } }).moves[0].ticketId, "vip");
  assert.match(plan([old(1)], [seat(1)]).error, /isn't on sale/);
});

test("the number of seats has to match", () => {
  assert.equal(plan([old(1), old(2)], [seat(1, "vip")]).error, "Choose 2 new seats.");
  assert.equal(plan([], []).ok, false);
});

test("early bird money stays saved when the buyer moves up", () => {
  const sold = { total: 100, metadata: { lines: [{ ticketId: "std", name: "Standard", qty: 2, price: 60, unit: 50 }] } };
  const res = plan([old(1)], [seat(1, "vip")], { sold });
  assert.deepEqual([res.difference, res.after.metadata.lines.map((l) => l.unit)], [40, [50, 90]]);
});

test("an order that no longer matches its seats is refused", () => {
  assert.match(plan([old(1, { ticketId: "vip" })], [seat(1, "kid")], { changes: { cheaper: "refund" } }).error, /have changed/);
});

test("the change's tax joins the order's", () => {
  const vat = (amount) => ({ inclusive: false, lines: [{ name: "VAT", percent: 20, amount }] });
  assert.deepEqual(taxAfter({ inclusive: false, amount: 24, lines: vat(24).lines, taxNumber: "GB1" }, vat(8)), { taxNumber: "GB1", inclusive: false, amount: 32, lines: [{ name: "VAT", percent: 20, amount: 32 }] });
  assert.equal(taxAfter(null, vat(8)).amount, 8);
  assert.equal(taxAfter(null, { lines: [] }), null);
});

test("a refund takes the latest payment first and never more than each one", () => {
  const payments = [{ intent: "first", paid: 12000, refunded: 0 }, { intent: "change", paid: 4000, refunded: 1000 }];
  assert.deepEqual(spreadRefund(payments, 5000).map(({ intent, amount }) => [intent, amount]), [["change", 3000], ["first", 2000]]);
  assert.equal(spreadRefund(payments, 15001), null);
});

test("the history says what moved", () => {
  assert.equal(movesText(plan([old(1)], [seat(1, "vip")]).moves), "Row A · Seat 1 to Row F · Seat 1");
});

test("an order loaded without its ticket price stops the change instead of counting as $0", () => {
  assert.throws(() => plan([old(1)], [seat(1, "vip")], { sold: { ticket_price: undefined } }), /without its ticket price/);
});
