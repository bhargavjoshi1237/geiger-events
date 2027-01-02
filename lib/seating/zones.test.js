import { test } from "node:test";
import assert from "node:assert/strict";

import { publicPlacesLeft, seatedSales, seatlessProblem, soldOnMap, standingLeft, standingZones, ticketOnMap, ticketPlaces } from "./zones.js";

const SECTIONS = [
  { id: "a", name: "A", kind: "seated", capacity: 0 },
  { id: "pit", name: "Pit", kind: "ga", capacity: 100 },
  { id: "side", name: "Side pit", kind: "ga", capacity: 50 },
];
// "chair" is only seated, "floor" only standing, "mixed" is both.
const seatedOnly = { a: "chair" };
const standingOnly = { pit: "floor" };
const mixed = { a: "mixed", pit: "mixed" };

const ask = (sectionTiers, ticketId, qty, extra = {}) =>
  seatlessProblem({ sections: SECTIONS, sectionTiers, lines: [{ ticketId, qty }], ...extra });

test("a ticket's places are split into chairs and standing, whatever type its id is", () => {
  const places = ticketPlaces(SECTIONS, { a: 7, pit: "7", side: 7 }, "7");
  assert.deepEqual(places.seated.map((s) => s.id), ["a"]);
  assert.deepEqual(places.standing.map((s) => s.id), ["pit", "side"]);
  assert.equal(places.capacity, 150);
});

test("a section left over from another map doesn't count", () => {
  const places = ticketPlaces(SECTIONS, { gone: "chair" }, "chair");
  assert.equal(places.seated.length + places.standing.length, 0);
  assert.equal(ask({ gone: "chair" }, "chair", 1), "");
});

test("a ticket sold only in chairs needs a seat hold", () => {
  assert.match(ask(seatedOnly, "chair", 1), /choose your seats/);
  assert.equal(ask(seatedOnly, "parking", 1), "");
});

test("a ticket only a price level sells needs a seat hold too", () => {
  const levels = [{ id: "gold", ticketIds: ["child"] }];
  assert.match(ask(seatedOnly, "child", 1, { levels }), /choose your seats/);
  assert.equal(ask(seatedOnly, "parking", 1, { levels }), "");
  assert.equal(soldOnMap({ seating: { seatMapId: "m", sectionTiers: {}, levels } }, { id: "child" }), true);
  assert.equal(soldOnMap({ seating: { seatMapId: "m", sectionTiers: {}, levels } }, { id: "parking" }), false);
});

test("standing sales stop at the zone's capacity", () => {
  assert.equal(ask(standingOnly, "floor", 2, { ticketSold: { floor: 98 } }), "");
  assert.match(ask(standingOnly, "floor", 3, { ticketSold: { floor: 98 } }), /Only 2 standing places are left/);
  assert.match(ask(standingOnly, "floor", 2, { ticketSold: { floor: 99 } }), /Only 1 standing place is left/);
  assert.match(ask(standingOnly, "floor", 1, { ticketSold: { floor: 100 } }), /sold out/);
});

test("on a mixed ticket, sales that came with a chair leave the standing places alone", () => {
  const ticketSold = { mixed: 130 };
  assert.equal(ask(mixed, "mixed", 10, { ticketSold, seatedByTicket: { mixed: 40 } }), "");
  assert.match(ask(mixed, "mixed", 11, { ticketSold, seatedByTicket: { mixed: 40 } }), /Only 10/);
  assert.match(ask(mixed, "mixed", 1, { ticketSold }), /choose seats on the map/);
});

test("a zone with no capacity set sells nothing online", () => {
  const sections = [{ id: "pit", kind: "ga", capacity: 0 }];
  assert.match(seatlessProblem({ sections, sectionTiers: standingOnly, lines: [{ ticketId: "floor", qty: 1 }] }), /sold out/);
});

test("a bundle is held to its standing places, adding up repeated tickets", () => {
  const bundle = (lines, ticketSold = {}) =>
    seatlessProblem({ sections: SECTIONS, sectionTiers: { ...seatedOnly, ...standingOnly }, lines, ticketSold, bundle: true });
  assert.equal(bundle([{ ticketId: "chair", qty: 2 }, { ticketId: "floor", qty: 2 }]), "");
  assert.match(bundle([{ ticketId: "floor", qty: 1 }, { ticketId: "floor", qty: 1 }], { floor: 99 }), /Only 1/);
});

test("seated sales are counted once per order, by what the order bought", () => {
  const rows = [
    { orderId: "o1", quantity: 2 },
    { orderId: "o1", quantity: 2 },
    // Moved to another chair: a third row for the same two tickets.
    { orderId: "o1", quantity: 2 },
    // A group is one order per person, each with its own chair.
    { orderId: "o2", quantity: 1 },
    { orderId: "o3", quantity: 1 },
    { orderId: null, quantity: 4 },
  ];
  assert.equal(seatedSales(rows), 4);
  assert.equal(seatedSales(null), 0);
});

test("places left never go below zero or above the capacity", () => {
  assert.equal(standingLeft({ capacity: 10, sold: 25 }), 0);
  assert.equal(standingLeft({ capacity: 10, sold: 3, seated: 9 }), 10);
});

test("the picker lists the zones on sale, each capped at its own size", () => {
  const zones = standingZones({
    sections: SECTIONS,
    sectionTiers: { a: "chair", pit: "floor", side: "floor" },
    tickets: [{ id: "floor", name: "Floor", price: "45" }],
    leftOf: () => 60,
  });
  assert.deepEqual(zones.map((z) => [z.id, z.price, z.left]), [["pit", 45, 60], ["side", 45, 50]]);
  assert.deepEqual(standingZones({ sections: SECTIONS, sectionTiers: {}, tickets: [], leftOf: () => 1 }), []);
});

test("a buyer's page uses the database's count, and works one out without it", () => {
  const seats = [{ id: "1", sectionId: "a" }, { id: "2", sectionId: "a" }, { id: "3", sectionId: "x" }];
  const ask = (sections) =>
    publicPlacesLeft({
      places: ticketPlaces(sections, mixed, "mixed"),
      ticketId: "mixed",
      ticketSold: { mixed: 30 },
      seats,
      taken: new Set(["1", "3"]),
    });
  assert.equal(ask(SECTIONS), 71);
  assert.equal(ask(SECTIONS.map((s) => (s.id === "pit" ? { ...s, ticketPlacesLeft: 0 } : s))), 0);
});

test("what needs the map: tickets in a section and bundles holding one", () => {
  const event = {
    seating: { seatMapId: "m", sectionTiers: seatedOnly },
    bundles: [
      { id: "b1", items: [{ ticketId: "chair", qty: 2 }] },
      { id: "b2", items: [{ ticketId: "parking", qty: 1 }] },
    ],
  };
  assert.equal(soldOnMap(event, { id: "chair" }), true);
  assert.equal(soldOnMap(event, { id: "parking" }), false);
  assert.equal(soldOnMap(event, { id: null, bundleId: "b1" }), true);
  assert.equal(soldOnMap(event, { id: null, bundleId: "b2" }), false);
  assert.equal(soldOnMap({ seating: null }, { id: "chair" }), false);
  assert.equal(ticketOnMap({ a: null }, null), false);
});
