import { test } from "node:test";
import assert from "node:assert/strict";

import { buildSeatIndex } from "../events/seating/selection.js";
import {
  STATUS_LABELS,
  extrasText,
  mainGroup,
  matchSales,
  matchText,
  mix,
  moneyTexts,
  salesBySection,
  seatList,
  seatSales,
  seatText,
  sectionListing,
  sectionText,
  soldShare,
  splitText,
  zoneNames,
} from "./seat_sales.js";

const row = (sectionId, rowLabel, n, extra = {}) =>
  Array.from({ length: n }, (_, i) => ({ id: `${sectionId}${rowLabel}${i + 1}`, sectionId, rowLabel, seatLabel: String(i + 1), kind: "standard", ...extra }));

// Stalls: row A is Gold (Adult or Child), row B sells its section's Adult ticket. Balcony sells Child. The pit stands.
const SECTIONS = [
  { id: "st", name: "Stalls", kind: "seated" },
  { id: "ba", name: "Balcony", kind: "seated" },
  { id: "pit", name: "Pit", kind: "ga", capacity: 100, ticketPlacesLeft: 90 },
];
const SEATS = [...row("st", "A", 4), ...row("st", "B", 4), ...row("ba", "A", 3)];
const EVENT = {
  id: "e1",
  name: "Show",
  payments: { currency: "usd" },
  tickets: [{ id: 1, name: "Adult", price: 50 }, { id: "2", name: "Child", price: 20 }, { id: "3", name: "Standing", price: 15 }],
  seating: {
    seatMapId: "m1",
    sectionTiers: { st: 1, ba: "2", pit: "3" },
    levels: [{ id: "gold", name: "Gold", color: "#e13154", ticketIds: ["1", "2"] }],
    holds: [{ id: "press", name: "Press" }],
  },
};
const PAINT = [{ sectionId: "st", rowLabel: "A", seatId: null, levelId: "gold" }];

const order = (id, extra = {}) => {
  const base = { id, eventId: "e1", name: `Buyer ${id}`, email: `${id}@x.co`, ticket: "Adult", price: 50, quantity: 1, total: 50, refundedTotal: 0, cancelledAt: null, displayStatus: "Paid", ...extra };
  return { lines: [{ ticketId: "1", name: base.ticket, qty: base.quantity, price: 50, unit: 50 }], ...base };
};
const standingOrder = (id, qty, extra = {}) =>
  order(id, { ticket: "Standing", price: 15, quantity: qty, lines: [{ ticketId: "3", name: "Standing", qty, price: 15, unit: 15 }], ...extra });
const paidIn = (currency) => ({ stripePaymentDetails: { checkoutSession: { currency } } });
const seat = (seatId, orderId, extra = {}) => ({ id: `as-${seatId}`, seatId, orderId, ticketId: "1", price: 50, status: "sold", ...extra });

function build({ event = EVENT, sections = SECTIONS, seats = SEATS, assignments = [], orders = [], taken, paint = PAINT } = {}) {
  const live = { sections, seats, paint, taken: new Set(taken ?? assignments.map((a) => a.seatId)) };
  const index = buildSeatIndex(live);
  const sales = seatSales({ event, index, live, assignments, orders });
  return { sales, index, event, seatById: index.seatById };
}
const group = (sales, key) => sales.groups.find((g) => g.key === key);
const textOf = (ctx, id) => seatText(ctx, ctx.seatById.get(id));

// Whichever way the seats are added up, the numbers have to be the same ones.
function assertAgrees(sales) {
  const add = (tallies, key) => tallies.reduce((n, tally) => n + tally[key], 0);
  for (const key of ["seats", ...Object.keys(STATUS_LABELS)]) {
    assert.equal(add(sales.groups, key), sales.totals[key], `groups ${key}`);
    assert.equal(add([...sales.sections.values()], key), sales.totals[key], `sections ${key}`);
  }
  assert.equal(Object.keys(STATUS_LABELS).reduce((n, status) => n + sales.totals[status], 0), sales.totals.seats);
  for (const [currency, amount] of sales.totals.money) {
    assert.equal(sales.groups.reduce((n, g) => n + (g.money.get(currency) || 0), 0), amount);
    assert.equal([...sales.sections.values()].reduce((n, s) => n + (s.money.get(currency) || 0), 0), amount);
  }
}

test("nothing sold: every seat with a ticket is open, in its level or its section's ticket", () => {
  const { sales } = build();
  assert.deepEqual(sales.groups.map((g) => [g.key, g.name, g.seats, g.open, g.sold]), [
    ["level:gold", "Gold", 4, 4, 0],
    ["ticket:1", "Adult", 4, 4, 0],
    ["ticket:2", "Child", 3, 3, 0],
  ]);
  assert.deepEqual(moneyTexts(sales.money, EVENT), ["$0"]);
  assertAgrees(sales);
});

test("each colour in the key is its own", () => {
  const { sales } = build();
  const colors = [...sales.groups, ...sales.standing].map((g) => g.color);
  assert.equal(colors[0], "#e13154");
  assert.equal(new Set(colors).size, 4);
});

test("an order across two levels counts each seat once, at its own price", () => {
  const mixed = order("o1", {
    quantity: 3,
    total: 120,
    lines: [{ ticketId: "1", name: "Adult", qty: 2, price: 50, unit: 50 }, { ticketId: "2", name: "Child", qty: 1, price: 20, unit: 20 }],
  });
  const { sales } = build({ orders: [mixed], assignments: [seat("stA1", "o1"), seat("stB1", "o1"), seat("stA2", "o1", { ticketId: "2", price: 20 })] });
  assert.deepEqual([...group(sales, "level:gold").money], [["usd", 70]]);
  assert.deepEqual([...group(sales, "ticket:1").money], [["usd", 50]]);
  assert.deepEqual([...sales.money], [["usd", 120]]);
  assert.equal(splitText(group(sales, "level:gold")), "Adult 1, Child 1");
  assert.equal(splitText(group(sales, "ticket:1")), "");
  assert.equal(sales.standingTotals.sold, 0);
  assertAgrees(sales);
});

test("a seat given away isn't a sale and has no money", () => {
  const ctx = build({ orders: [order("o1", { name: "Grace", total: 0 })], assignments: [seat("stA1", "o1", { status: "comp", price: 0 })] });
  const gold = group(ctx.sales, "level:gold");
  assert.deepEqual([gold.sold, gold.given, gold.open, gold.money.size], [0, 1, 3, 0]);
  assert.equal(extrasText(gold), "1 given away");
  assert.equal(textOf(ctx, "stA1"), "Stalls A1 · given to Grace · Adult · free");
  assertAgrees(ctx.sales);
});

test("held, house, unticketed and checkout seats are neither sold nor left", () => {
  const seats = SEATS.map((s) => (s.id === "stB4" ? { ...s, kind: "house" } : s)).concat(row("no", "A", 2));
  const sections = [...SECTIONS, { id: "no", name: "Boxes", kind: "seated" }];
  const assignments = [seat("stA1", null, { status: "blocked", holdId: "press", price: 0 }), seat("stA2", null, { status: "blocked", price: 0 })];
  const ctx = build({ seats, sections, assignments, taken: ["stA1", "stA2", "stB1"] });
  assert.deepEqual(
    Object.fromEntries(Object.keys(STATUS_LABELS).map((key) => [key, ctx.sales.totals[key]])),
    { sold: 0, given: 0, held: 2, checkout: 1, open: 7, off: 3 },
  );
  assert.equal(textOf(ctx, "stA1"), "Stalls A1 · held under Press");
  assert.equal(textOf(ctx, "stA2"), "Stalls A2 · held off sale");
  assert.equal(textOf(ctx, "stB1"), "Stalls B1 · in someone's checkout");
  assert.equal(textOf(ctx, "stB4"), "Stalls B4 · house seat, not sold to the public");
  assert.equal(textOf(ctx, "noA1"), "Boxes A1 · not on sale");
  assert.equal(textOf(ctx, "stA3"), "Stalls A3 · open · Gold: Adult, Child");
  assert.equal(textOf(ctx, "baA1"), "Balcony A1 · open · Child");
  assert.equal(group(ctx.sales, "none").off, 2);
  assert.equal(group(ctx.sales, "none").color, null);
  assertAgrees(ctx.sales);
});

test("a cancelled order's seats are open again, even while the seats list still has them", () => {
  const orders = [order("o1", { cancelledAt: "2026-12-24", displayStatus: "Cancelled" }), order("o2")];
  const assignments = [
    seat("stA1", "o1"),
    seat("stA2", "o2"),
    // Cancelled too, but only the seat's own copy of the order says so.
    seat("stA3", "o9", { order: { status: "cancelled" } }),
  ];
  const ctx = build({ orders, assignments });
  assert.deepEqual([ctx.sales.totals.sold, ctx.sales.totals.open, ctx.sales.totals.checkout], [1, 10, 0]);
  assert.deepEqual([...ctx.sales.money], [["usd", 50]]);
  assert.equal(ctx.sales.assignmentOf(ctx.seatById.get("stA1")), null);
  assertAgrees(ctx.sales);
});

test("two currencies are listed apart, never added up", () => {
  const orders = [order("o1", paidIn("eur")), order("o2", paidIn("usd")), order("o3")];
  const ctx = build({ orders, assignments: [seat("stA1", "o1"), seat("stA2", "o2"), seat("stB1", "o3", { price: 12.5 })] });
  assert.deepEqual([...ctx.sales.money], [["eur", 50], ["usd", 62.5]]);
  assert.deepEqual(moneyTexts(ctx.sales.money, EVENT), ["€50", "$62.50"]);
  assert.deepEqual([...group(ctx.sales, "level:gold").money], [["eur", 50], ["usd", 50]]);
  assert.equal(textOf(ctx, "stA1"), "Stalls A1 · Buyer o1 · Adult · €50");
  assertAgrees(ctx.sales);
});

test("cents don't drift", () => {
  const { sales } = build({ orders: [order("o1")], assignments: ["stA1", "stA2", "stA3"].map((id) => seat(id, "o1", { price: 0.1 })) });
  assert.deepEqual([...sales.money], [["usd", 0.3]]);
});

test("a seat whose order isn't in the list still counts, in the event's currency, with the name on the seat", () => {
  const event = { ...EVENT, payments: { currency: "gbp" } };
  const ctx = build({ event, assignments: [seat("stA1", "new", { attendeeName: "Alan" })] });
  assert.deepEqual([...ctx.sales.money], [["gbp", 50]]);
  assert.equal(ctx.sales.orderById.has("new"), false);
  assert.equal(ctx.sales.assignmentOf(ctx.seatById.get("stA1")).orderId, "new");
  assert.equal(textOf(ctx, "stA1"), "Stalls A1 · Alan · Adult · £50");
});

test("another event's orders are ignored", () => {
  const { sales } = build({ orders: [standingOrder("o1", 5, { eventId: "e2" })] });
  assert.equal(sales.orderById.size, 0);
  assert.equal(sales.standingTotals.sold, 0);
});

test("a refund shows on the label; the seat stays sold until it's given back", () => {
  const ctx = build({ orders: [order("o1", { refundedTotal: 10, displayStatus: "Partially refunded" })], assignments: [seat("stA1", "o1")] });
  assert.equal(textOf(ctx, "stA1"), "Stalls A1 · Buyer o1 · Adult · $50 · partially refunded");
  assert.equal(ctx.sales.totals.sold, 1);
});

test("a ticket that was deleted keeps the name it sold under", () => {
  const sold = order("o1", { lines: [{ ticketId: "7", name: "Early", qty: 1, price: 30, unit: 30 }] });
  const ctx = build({ orders: [sold], assignments: [seat("stA1", "o1", { ticketId: "7", price: 30 })] });
  assert.equal(textOf(ctx, "stA1"), "Stalls A1 · Buyer o1 · Early · $30");
});

test("sold seats that left the map are counted apart", () => {
  const { sales } = build({ orders: [order("o1")], assignments: [seat("gone1", "o1"), seat("gone2", "o1", { status: "comp", price: 0 }), seat("gone3", null, { status: "blocked" }), seat("stA1", "o1")] });
  assert.deepEqual([sales.elsewhere.sold, sales.elsewhere.given, [...sales.elsewhere.money]], [1, 1, [["usd", 50]]]);
  assert.deepEqual([...sales.money], [["usd", 50]]);
});

test("a standing zone shows sold of capacity from its ticket's orders, without cancelled or refunded ones", () => {
  const orders = [
    standingOrder("o1", 4),
    // Bought at early bird; the price before it is what seats record too.
    standingOrder("o2", 2, { price: 10, earlybird: { perTicket: 5 } }),
    standingOrder("o3", 3, { cancelledAt: "2026-12-24", displayStatus: "Cancelled" }),
    standingOrder("o4", 1, { displayStatus: "Refunded" }),
    // Recorded before orders kept the ticket's id.
    standingOrder("o5", 1, { lines: [{ ticketId: null, name: "Standing", qty: 1, price: 15, unit: 15 }] }),
  ];
  const { sales, event } = build({ orders });
  const [pit] = sales.standing;
  assert.deepEqual([pit.sold, pit.capacity, pit.left, pit.off], [7, 100, 90, 3]);
  assert.deepEqual([...pit.money], [["usd", 105]]);
  assert.deepEqual([...sales.money], [["usd", 105]]);
  assert.equal(sectionText({ sales, event }, SECTIONS[2]), "Pit · 7 of 100 standing sold · $105 · 90 left");
  assert.equal(soldShare(sales, SECTIONS[2]), 0.07);
});

test("zones that share a ticket share one total, and chairs under that ticket aren't standing", () => {
  const sections = [...SECTIONS, { id: "floor", name: "Floor", kind: "ga", capacity: 50, ticketPlacesLeft: 90 }];
  const seating = { ...EVENT.seating, sectionTiers: { ...EVENT.seating.sectionTiers, ba: "3", floor: "3" } };
  const event = { ...EVENT, seating };
  const orders = [standingOrder("o1", 4), standingOrder("o2", 2)];
  const { sales } = build({ event, sections, orders, assignments: [seat("baA1", "o2", { ticketId: "3", price: 15 }), seat("baA2", "o2", { ticketId: "3", price: 15 })] });
  assert.equal(sales.standing.length, 1);
  const [pool] = sales.standing;
  assert.deepEqual([zoneNames(pool), pool.sold, pool.capacity], ["Pit and Floor", 4, 150]);
  assert.deepEqual([group(sales, "ticket:3").sold, [...group(sales, "ticket:3").money]], [2, [["usd", 30]]]);
  assert.equal(pool.color, group(sales, "ticket:3").color);
  assert.deepEqual([...sales.money], [["usd", 90]]);
  assert.equal(sales.poolOf(sections[2]), sales.poolOf(sections[3]));
  assert.equal(sectionText({ sales, event }, sections[3]), "Floor · one total with Pit · 4 of 150 standing sold · $60 · 90 left");
});

test("a bundle's standing places count, without a price of their own", () => {
  const bundle = order("o1", { ticket: "Family", quantity: 2, lines: [{ ticketId: null, name: "Family", qty: 2, price: 80, unit: 80 }], bundle: { items: [{ ticketId: 3, qty: 3 }, { ticketId: "9", qty: 1 }] } });
  const [pit] = build({ orders: [bundle] }).sales.standing;
  assert.deepEqual([pit.sold, pit.bundled, pit.money.size], [6, 6, 0]);
});

test("a group's seats hang on its first order, so its other orders aren't standing", () => {
  const event = { ...EVENT, seating: { ...EVENT.seating, sectionTiers: { ...EVENT.seating.sectionTiers, pit: "1" } } };
  const orders = [order("o1", { group: { id: "g", size: 2 } }), order("o2", { group: { id: "g", size: 2 } }), order("o3", { group: { id: "h", size: 1 } })];
  const { sales } = build({ event, orders, assignments: [seat("stB1", "o1"), seat("stB2", "o1")] });
  assert.equal(sales.standing[0].sold, 1);
  assert.deepEqual([...matchSales(sales, [orders[1]]).seats], ["stB1", "stB2"]);
});

test("zones with no ticket or no capacity don't invent numbers", () => {
  const sections = [{ id: "pit", name: "Pit", kind: "ga", capacity: 0 }, { id: "yard", name: "Yard", kind: "ga", capacity: 40 }];
  const { sales, event } = build({ sections, seats: [], paint: [], orders: [standingOrder("o1", 2)] });
  assert.equal(sales.standing.length, 1);
  assert.deepEqual([sales.standing[0].sold, sales.standing[0].left, sales.standing[0].off], [2, null, 0]);
  assert.equal(sectionText({ sales, event }, sections[0]), "Pit · 2 standing sold · $30");
  assert.equal(sectionText({ sales, event }, sections[1]), "Yard · not on sale");
  assert.equal(soldShare(sales, sections[0]), 0);
});

test("a search finds seats and standing places, and leaves the rest out", () => {
  const orders = [order("o1"), order("o2"), standingOrder("o3", 4)];
  const { sales, event } = build({ orders, assignments: [seat("stA1", "o1"), seat("stB1", "o1"), seat("baA1", "o2", { ticketId: "2", price: 20 }), seat("stA2", "new"), seat("stA3", null, { status: "blocked" })] });
  const found = matchSales(sales, [orders[0], orders[2]]);
  assert.deepEqual([[...found.seats], found.standing], [["stA1", "stB1"], 4]);
  assert.equal(matchText(found), "2 seats and 4 standing places match");
  assert.deepEqual(SECTIONS.map(found.inSection), [2, 0, 4]);
  assert.equal(sectionText({ sales, event, found }, SECTIONS[0]), "Stalls · 3 of 8 sold · $150 · 4 left · 1 held · 2 match");
  assert.equal(matchText(matchSales(sales, [orders[1]])), "1 seat matches");
  assert.equal(matchText(matchSales(sales, [orders[2]])), "4 standing places match");
  assert.equal(matchText(matchSales(sales, [])), "0 seats match");
});

test("the list for screen readers has the same numbers, and a sold out section isn't greyed out", () => {
  const orders = [order("o1"), standingOrder("o2", 4)];
  const { sales, event } = build({ orders, assignments: ["baA1", "baA2", "baA3"].map((id) => seat(id, "o1", { price: 20 })) });
  assert.deepEqual(sectionListing({ sales, event }, SECTIONS[1]), { available: undefined, unit: undefined, price: "3 sold for $60" });
  assert.deepEqual(sectionListing({ sales, event }, SECTIONS[2]), { available: 90, unit: "place", price: "4 sold for $60" });
  assert.equal(soldShare(sales, SECTIONS[1]), 1);
});

test("a section takes the colour most of its seats have", () => {
  const { sales } = build({ seats: [...SEATS, ...row("st", "C", 1)] });
  assert.equal(mainGroup(sales, "st").name, "Adult");
  assert.equal(mainGroup(sales, "nowhere"), null);
});

test("mix goes from one colour to the other", () => {
  assert.equal(mix("#000000", "#ff8000", 0), "#000000");
  assert.equal(mix("#000000", "#ff8000", 1), "#ff8000");
  assert.equal(mix("#000000", "#ff8000", 0.5), "#804000");
});

test("28,800 seats stay quick", () => {
  const sections = Array.from({ length: 96 }, (_, i) => ({ id: `s${i}`, name: `S${i}`, kind: "seated" }));
  const seats = sections.flatMap((s) => row(s.id, "A", 300));
  const event = { ...EVENT, seating: { ...EVENT.seating, sectionTiers: Object.fromEntries(sections.map((s) => [s.id, "1"])) } };
  const orders = Array.from({ length: 7200 }, (_, i) => order(`o${i}`, { quantity: 4 }));
  const assignments = seats.map((s, i) => seat(s.id, `o${Math.floor(i / 4)}`));
  const start = performance.now();
  const { sales } = build({ event, sections, seats, orders, assignments });
  const found = matchSales(sales, orders.slice(0, 3600));
  const took = performance.now() - start;
  assert.equal(sales.totals.sold, 28800);
  assert.equal(found.seats.size, 14400);
  assert.ok(took < 3000, `took ${Math.round(took)} ms`);
});

test("the seat list says who has each seat, in reading order", () => {
  const ctx = build({
    seats: [...row("ba", "A", 1), ...row("st", "A", 11), ...row("st", "B", 1, { note: "Pillar on the left", kind: "obstructed" })],
    assignments: [
      seat("stA2", "o1"),
      seat("stA10", null, { orderId: null, ticketId: null, price: 0, status: "blocked", holdId: "press" }),
      seat("baA1", "o2", { status: "comp", price: 0, ticketId: "2" }),
    ],
    orders: [order("o1"), order("o2", { price: 0, total: 0 })],
  });
  const [head, ...rows] = seatList(ctx, { refOf: (o) => `ORD-${o.id}` });
  const cell = (r, name) => r[head.indexOf(name)];
  assert.ok(rows.every((r) => r.length === head.length));
  // Balcony first, then row A in number order (2 before 10), then row B.
  assert.deepEqual(rows.map((r) => `${r[0]} ${r[1]}${r[2]}`).slice(0, 4), ["Balcony A1", "Stalls A1", "Stalls A2", "Stalls A3"]);
  assert.equal(cell(rows.at(-1), "Note"), "Pillar on the left");
  assert.deepEqual(["Status", "Price level", "Ticket", "Price", "Currency", "Name", "Email", "Order"].map((name) => cell(rows[2], name)), ["Sold", "Gold", "Adult", 50, "USD", "Buyer o1", "o1@x.co", "ORD-o1"]);
  assert.deepEqual(["Status", "Ticket", "Price", "Name"].map((name) => cell(rows[0], name)), ["Given away", "Child", 0, "Buyer o2"]);
  const held = rows.find((r) => r[0] === "Stalls" && r[1] === "A" && r[2] === "10");
  assert.deepEqual(["Status", "Held for", "Name", "Price"].map((name) => cell(held, name)), ["Held", "Press", "", ""]);
  // An open seat lists every ticket it can sell as.
  assert.deepEqual(["Status", "Ticket", "Order"].map((name) => cell(rows[1], name)), ["Open", "Adult, Child", ""]);
});

test("a search exports only the seats it found", () => {
  const orders = [order("o1"), order("o2")];
  const ctx = build({ assignments: [seat("stA1", "o1"), seat("stB2", "o2")], orders });
  const rows = seatList(ctx, { found: matchSales(ctx.sales, [orders[1]]) });
  assert.deepEqual(rows.slice(1).map((r) => r[1] + r[2]), ["B2"]);
});

test("sections add up to the same totals as the price levels", () => {
  const { sales } = build({ assignments: [seat("stA1", "o1"), seat("stB1", "o1"), seat("baA1", "o2", { ticketId: "2", price: 20 })], orders: [order("o1"), order("o2"), standingOrder("o3", 2)] });
  const rows = salesBySection(sales, SECTIONS);
  assert.deepEqual(rows.map((r) => [r.pool ? zoneNames(r.pool) : r.section.name, (r.pool || r.tally).sold]), [["Balcony", 1], ["Stalls", 2], ["Pit", 2]]);
  assert.equal(rows.reduce((n, r) => n + ((r.pool || r.tally).money.get("usd") || 0), 0), sales.money.get("usd"));
});

test("two zones under one ticket are one row", () => {
  const sections = [...SECTIONS, { id: "pit2", name: "Terrace", kind: "ga", capacity: 50, ticketPlacesLeft: 50 }];
  const event = { ...EVENT, seating: { ...EVENT.seating, sectionTiers: { ...EVENT.seating.sectionTiers, pit2: "3" } } };
  const { sales } = build({ sections, event, orders: [standingOrder("o3", 2)] });
  assert.equal(salesBySection(sales, sections).filter((r) => r.pool).length, 1);
});
