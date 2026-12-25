import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildSeatOffers,
  filterOffers,
  offerPriceRange,
  orderRow,
  sortOffers,
  suggestOffer,
} from "./offers.js";
import { generateSeats } from "./generate.js";
import { strandedSeats } from "./singles.js";

const TICKETS = [
  { id: "t-low", name: "Upper", price: 40 },
  { id: "t-high", name: "Floor", price: 150 },
];

const SECTIONS = [
  {
    id: "s1",
    name: "101",
    kind: "seated",
    x: 40,
    y: 60,
    width: 20,
    height: 10,
    rotation: 0,
    layout: { rows: 2, seatsPerRow: 6 },
  },
  {
    id: "s2",
    name: "102",
    kind: "seated",
    x: 40,
    y: 20,
    width: 20,
    height: 10,
    rotation: 180,
    layout: { rows: 2, seatsPerRow: 6 },
  },
];

const TIERS = { s1: "t-high", s2: "t-low" };
const ASPECT = "16/10";

function seatsFor(sections = SECTIONS) {
  const out = [];
  for (const section of sections) {
    generateSeats(section, ASPECT).forEach((seat, i) => {
      out.push({ ...seat, id: `${section.id}-${i}`, sectionId: section.id });
    });
  }
  return out;
}

const build = (opts = {}) =>
  buildSeatOffers({
    sections: SECTIONS,
    seats: seatsFor(),
    sectionTiers: TIERS,
    tickets: TICKETS,
    aspect: ASPECT,
    ...opts,
  });

test("one offer per section and row that has something to sell", () => {
  const offers = build();
  assert.equal(offers.length, 4);
  assert.deepEqual(
    [...new Set(offers.map((o) => o.sectionName))].sort(),
    ["101", "102"],
  );
});

test("an offer carries its section's ticket and price", () => {
  const offers = build();
  const floor = offers.find((o) => o.sectionName === "101");
  assert.equal(floor.price, 150);
  assert.equal(floor.ticketId, "t-high");
  assert.equal(floor.ticketName, "Floor");
});

test("a section with no ticket mapped to it is not on sale", () => {
  const offers = build({ sectionTiers: { s1: "t-high" } });
  assert.ok(offers.every((o) => o.sectionId === "s1"));
});

test("GA zones offer nothing — they sell by capacity, not by seat", () => {
  const ga = [{ ...SECTIONS[0], kind: "ga", capacity: 500 }];
  const offers = buildSeatOffers({
    sections: ga,
    seats: seatsFor(SECTIONS.slice(0, 1)),
    sectionTiers: TIERS,
    tickets: TICKETS,
    aspect: ASPECT,
  });
  assert.deepEqual(offers, []);
});

test("an offer's block is the requested number of ADJACENT seats", () => {
  const offers = build({ quantity: 3 });
  for (const offer of offers) {
    assert.ok(offer.fits, `${offer.sectionName} row ${offer.rowLabel} should fit 3`);
    assert.equal(offer.seatIds.length, 3);
    const nums = offer.seatLabels.map(Number);
    assert.deepEqual(nums, [nums[0], nums[0] + 1, nums[0] + 2], `${offer.seatLabels} not adjacent`);
  }
});

test("adjacency holds for a section that has been rotated to face the field", () => {
  const turned = { ...SECTIONS[0], rotation: 90 };
  const seats = generateSeats(turned, ASPECT).map((seat, i) => ({
    ...seat,
    id: `r-${i}`,
    sectionId: turned.id,
  }));
  const ordered = orderRow(
    seats.filter((s) => s.rowLabel === "A"),
    turned,
    ASPECT,
  );
  assert.deepEqual(
    ordered.map((s) => s.seatLabel),
    ["1", "2", "3", "4", "5", "6"],
  );
});

test("a taken seat breaks the block and shrinks what's available", () => {
  const seats = seatsFor();
  const rowA = seats.filter((s) => s.sectionId === "s1" && s.rowLabel === "A");
  const taken = new Set([rowA[2].id]);
  const offers = buildSeatOffers({
    sections: SECTIONS,
    seats,
    taken,
    sectionTiers: TIERS,
    tickets: TICKETS,
    aspect: ASPECT,
    quantity: 4,
  });
  const broken = offers.find((o) => o.sectionId === "s1" && o.rowLabel === "A");
  assert.equal(broken.available, 5);
  assert.equal(broken.fits, false);
  assert.deepEqual(broken.seatIds, []);
});

test("a fully sold row drops off the list entirely", () => {
  const seats = seatsFor();
  const taken = new Set(seats.filter((s) => s.rowLabel === "A").map((s) => s.id));
  const offers = buildSeatOffers({
    sections: SECTIONS,
    seats,
    taken,
    sectionTiers: TIERS,
    tickets: TICKETS,
    aspect: ASPECT,
  });
  assert.ok(offers.every((o) => o.rowLabel !== "A"));
  assert.equal(offers.length, 2);
});

test("the accessible filter counts only wheelchair and companion spaces", () => {
  const seats = seatsFor().map((s, i) =>
    i < 2 ? { ...s, kind: "wheelchair" } : s,
  );
  const offers = buildSeatOffers({
    sections: SECTIONS,
    seats,
    sectionTiers: TIERS,
    tickets: TICKETS,
    aspect: ASPECT,
    accessibleOnly: true,
  });
  assert.equal(offers.length, 1);
  assert.equal(offers[0].available, 2);
});

test("sorting by price puts the cheapest row first", () => {
  const sorted = sortOffers(build(), "price");
  assert.equal(sorted[0].price, 40);
  assert.equal(sorted[sorted.length - 1].price, 150);
});

test("sorting by section groups rows together in natural order", () => {
  const offers = [
    { sectionName: "102", rowLabel: "B", price: 10 },
    { sectionName: "101", rowLabel: "10", price: 99 },
    { sectionName: "101", rowLabel: "2", price: 99 },
  ];
  assert.deepEqual(
    sortOffers(offers, "section").map((o) => `${o.sectionName}${o.rowLabel}`),
    ["1012", "10110", "102B"],
  );
});

test("sorting by price breaks ties on seat quality, not on row label", () => {
  const offers = [
    { sectionName: "104", rowLabel: "A", price: 100, quality: 0.30 },
    { sectionName: "104", rowLabel: "B", price: 100, quality: 0.20 },
    { sectionName: "230", rowLabel: "C", price: 100, quality: 0.95 },
  ];
  assert.deepEqual(
    sortOffers(offers, "price").map((o) => o.sectionName + o.rowLabel),
    ["230C", "104A", "104B"],
  );
});

test("sorting by best puts the finest seat first whatever it costs", () => {
  const offers = [
    { sectionName: "104", rowLabel: "A", price: 40, quality: 0.2 },
    { sectionName: "230", rowLabel: "C", price: 900, quality: 0.9 },
  ];
  assert.equal(sortOffers(offers, "best")[0].sectionName, "230");
});

test("an offer carries the quality of its row when one is supplied", () => {
  const seats = seatsFor();
  const quality = { "s1::A": { score: 0.75 } };
  const offers = buildSeatOffers({
    sections: SECTIONS,
    seats,
    sectionTiers: TIERS,
    tickets: TICKETS,
    aspect: ASPECT,
    quality,
  });
  const rowA = offers.find((o) => o.sectionId === "s1" && o.rowLabel === "A");
  assert.equal(rowA.quality, 0.75);
  const other = offers.find((o) => o.rowLabel !== "A");
  assert.equal(other.quality, 0);
});

test("the price range spans the cheapest and dearest offer", () => {
  assert.deepEqual(offerPriceRange(build()), { min: 40, max: 150 });
  assert.deepEqual(offerPriceRange([]), { min: 0, max: 0 });
});

test("the price filter keeps the dearest seat inside its own range", () => {
  const offers = build();
  const { max } = offerPriceRange(offers);
  assert.equal(filterOffers(offers, { maxPrice: max }).length, offers.length);
  assert.ok(filterOffers(offers, { maxPrice: 40 }).every((o) => o.price <= 40));
  assert.equal(filterOffers(offers, { maxPrice: null }).length, offers.length);
});

test("one price on sale reports no range at all", () => {
  const offers = [{ price: 2015.3 }, { price: 2015.3 }, { price: 2015.3 }];
  assert.deepEqual(offerPriceRange(offers), { min: 2015.3, max: 2015.3 });
});

test("the cheapest offer survives the bottom of its own range", () => {
  const offers = [{ price: 40.5 }, { price: 90.25 }, { price: 150.75 }];
  const range = offerPriceRange(offers);
  const atFloor = filterOffers(offers, { maxPrice: range.min });
  assert.ok(atFloor.length > 0, "the bottom of the range must not empty the list");
  assert.equal(atFloor[0].price, 40.5);
});

test("the filter can drop rows that can't seat the party together", () => {
  const offers = [
    { price: 10, fits: true },
    { price: 10, fits: false },
  ];
  assert.equal(filterOffers(offers, { fittingOnly: true }).length, 1);
});

const withKinds = (kinds) =>
  seatsFor(SECTIONS.slice(0, 1))
    .filter((s) => s.rowLabel === "A")
    .map((s) => ({ ...s, kind: kinds[Number(s.seatLabel) - 1] ?? "standard" }));

const offerRow = (seats, extra = {}) =>
  buildSeatOffers({ sections: SECTIONS, seats, sectionTiers: TIERS, tickets: TICKETS, aspect: ASPECT, ...extra })[0];

test("house seats are neither counted nor offered, and break a row in two", () => {
  const offer = offerRow(withKinds(["standard", "standard", "house"]), { quantity: 4 });
  assert.equal(offer.available, 5);
  assert.equal(offer.fits, false);
  assert.deepEqual(offerRow(withKinds(["house"]), { quantity: 2 }).seatLabels, ["3", "4"]);
  assert.equal(offerRow(withKinds(Array(6).fill("house"))), undefined);
});

test("the block nearest the middle of the row is offered first", () => {
  const row = withKinds([]);
  assert.deepEqual(offerRow(row, { quantity: 2 }).seatLabels, ["3", "4"]);
  assert.deepEqual(offerRow(row, { quantity: 4 }).seatLabels, ["2", "3", "4", "5"]);
  const middleGone = new Set(row.filter((s) => ["3", "4"].includes(s.seatLabel)).map((s) => s.id));
  assert.deepEqual(offerRow(row, { quantity: 2, taken: middleGone }).seatLabels, ["1", "2"]);
});

test("a block with a clear view is offered before a restricted one in the same row", () => {
  const seats = withKinds(["obstructed", "obstructed"]);
  const clear = offerRow(seats, { quantity: 2 });
  assert.deepEqual(clear.seatLabels, ["3", "4"]);
  assert.equal(clear.restricted, false);
  // Five in a row can't avoid seat 2, but needn't take seat 1.
  const partly = offerRow(seats, { quantity: 5 });
  assert.deepEqual(partly.seatLabels, ["2", "3", "4", "5", "6"]);
  assert.equal(partly.restricted, true);
});

test("standard chairs are offered before accessible spaces, even with a restricted view", () => {
  const offer = offerRow(withKinds(["wheelchair", "companion", "obstructed", "obstructed", "wheelchair", "companion"]), { quantity: 2 });
  assert.deepEqual(offer.seatLabels, ["3", "4"]);
  assert.equal(offer.accessible, false);
});

test("a restricted row doesn't lead when rows are otherwise equal", () => {
  const same = { sectionName: "101", price: 40, quality: 0.5, fits: true };
  const rows = [{ ...same, rowLabel: "A", restricted: true }, { ...same, rowLabel: "B", restricted: false }];
  for (const mode of ["best", "price"]) assert.equal(sortOffers(rows, mode)[0].rowLabel, "B");
  assert.equal(suggestOffer(rows).rowLabel, "B");
});

test("the suggested row fits, and only uses accessible spaces when nothing else does", () => {
  const row = (rowLabel, extra) => ({ sectionName: "1", rowLabel, price: 40, quality: 0.5, fits: true, ...extra });
  assert.equal(suggestOffer([row("A", { fits: false, quality: 1 }), row("B", { accessible: true, quality: 0.9 }), row("C")]).rowLabel, "C");
  assert.equal(suggestOffer([row("B", { accessible: true })]).rowLabel, "B");
  assert.equal(suggestOffer([row("A", { fits: false })]), null);
  assert.equal(suggestOffer(), null);
});

test("a ticket id saved as a number still matches its section", () => {
  const offers = build({ sectionTiers: { s1: "7" }, tickets: [{ id: 7, name: "Floor", price: 10 }] });
  assert.equal(offers.length, 2);
});

test("empty input degrades rather than throwing", () => {
  assert.deepEqual(buildSeatOffers(), []);
  assert.deepEqual(sortOffers(), []);
  assert.deepEqual(filterOffers(), []);
  assert.deepEqual(orderRow(), []);
});

const LEVELS = [
  { id: "gold", name: "Gold", color: "#aaaaaa", ticketIds: ["adult", "child"] },
  { id: "side", name: "Side", color: "#bbbbbb", ticketIds: ["cheap"] },
];
const LEVEL_TICKETS = [
  { id: "adult", name: "Adult", price: 50 },
  { id: "child", name: "Child", price: 30 },
  { id: "cheap", name: "Side seat", price: 20 },
  { id: "plain", name: "Standard", price: 40 },
];
const LINE = { id: "r", name: "R", kind: "seated", x: 0, y: 0, width: 60, height: 10 };
const lineRow = (n, rowLabel = "A") =>
  Array.from({ length: n }, (_, i) => ({ id: `${rowLabel}${i + 1}`, sectionId: "r", rowLabel, seatLabel: String(i + 1), x: i * 2, y: 5, kind: "standard" }));
const paintSeats = (levelId, ids) => ids.map((id) => ({ sectionId: "r", rowLabel: id[0], seatId: id, levelId }));
const offersOf = (seats, extra = {}) =>
  buildSeatOffers({ sections: [LINE], seats, sectionTiers: { r: "plain" }, levels: LEVELS, tickets: LEVEL_TICKETS, aspect: 1, ...extra });

test("a row mixing levels has one offer for each, every block inside one level", () => {
  const paint = [{ sectionId: "r", rowLabel: "A", seatId: null, levelId: "gold" }, ...paintSeats("side", ["A1", "A2", "A8"])];
  const offers = offersOf([...lineRow(8), ...lineRow(4, "B")], { paint, quantity: 2 });
  const byId = Object.fromEntries(offers.map((o) => [o.id, o]));
  assert.deepEqual(Object.keys(byId).sort(), ["r::A::gold", "r::A::side", "r::B"]);
  assert.deepEqual(byId["r::A::side"].seatIds, ["A1", "A2"]);
  assert.equal(byId["r::A::side"].available, 3);
  assert.ok(byId["r::A::gold"].seatIds.every((id) => ["A3", "A4", "A5", "A6", "A7"].includes(id)));
  assert.deepEqual([byId["r::A::gold"].price, byId["r::A::gold"].several, byId["r::A::gold"].level.name], [30, true, "Gold"]);
  assert.deepEqual([byId["r::A::gold"].ticketIds, byId["r::B"].ticketIds], [["adult", "child"], ["plain"]]);
  assert.deepEqual([byId["r::B"].price, byId["r::B"].several, byId["r::B"].level], [40, false, null]);
  assert.equal(offersOf(lineRow(8), { paint, quantity: 4 }).find((o) => o.id === "r::A::side").fits, false);
});

test("a chosen ticket only offers the chairs that sell under it", () => {
  const paint = paintSeats("gold", ["A1", "A2", "A3"]);
  const [offer, ...rest] = offersOf(lineRow(6), { paint, quantity: 2, tickets: [LEVEL_TICKETS[1]] });
  assert.equal(rest.length, 0);
  assert.deepEqual([offer.id, offer.ticketId, offer.price, offer.several], ["r::A::gold", "child", 30, false]);
});

test("no lone seats: a block that strands nobody is offered first", () => {
  const seats = lineRow(5);
  assert.deepEqual(offersOf(seats, { quantity: 3 })[0].seatIds, ["A2", "A3", "A4"]);
  const [offer] = offersOf(seats, { quantity: 3, noSingles: true });
  assert.equal(offer.strands, false);
  assert.ok(offer.seatIds.includes("A1") || offer.seatIds.includes("A5"));
});

test("an offer that can't help leaving a lone seat says so, and isn't suggested", () => {
  // The level covers seats 2 to 3, so taking both leaves seat 1 alone while seats elsewhere in the row wouldn't.
  const offers = offersOf(lineRow(6), { paint: paintSeats("gold", ["A2", "A3"]), quantity: 2, noSingles: true });
  const gold = offers.find((o) => o.id === "r::A::gold");
  assert.deepEqual([gold.fits, gold.strands], [true, true]);
  assert.equal(suggestOffer([gold]), null);
  assert.equal(suggestOffer(offers).id, "r::A");
});

test("what an offer says about lone seats is what the checkout will say", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let round = 0; round < 1500; round += 1) {
    const seats = lineRow(3 + Math.floor(random() * 9)).filter(() => random() > 0.08);
    for (const seat of seats) if (random() < 0.12) seat.kind = "wheelchair";
    const taken = new Set(seats.filter(() => random() < 0.2).map((s) => s.id));
    const paint = paintSeats("gold", seats.filter(() => random() < 0.4).map((s) => s.id));
    const quantity = 1 + Math.floor(random() * 4);
    for (const offer of offersOf(seats, { taken, paint, quantity, noSingles: true })) {
      if (!offer.fits) continue;
      const alone = strandedSeats({ seats, sections: [LINE], chosenIds: offer.seatIds, isOpen: (s) => !taken.has(s.id), aspect: 1 });
      assert.equal(offer.strands, alone.length > 0, `round ${round}, ${offer.id}`);
    }
  }
});

test("an arena with levels is worked out quickly", () => {
  const sections = Array.from({ length: 64 }, (_, i) => ({ ...LINE, id: `s${i}`, name: String(i) }));
  const seats = sections.flatMap((s) => lineRow(212).map((seat, i) => ({ ...seat, id: `${s.id}-${i}`, sectionId: s.id, rowLabel: String(Math.floor(i / 20)) })));
  const paint = sections.map((s, i) => ({ sectionId: s.id, rowLabel: null, seatId: null, levelId: i % 2 ? "gold" : "side" }));
  const started = performance.now();
  const offers = buildSeatOffers({ sections, seats, levels: LEVELS, paint, tickets: LEVEL_TICKETS, aspect: 1, quantity: 4, noSingles: true });
  assert.equal(seats.length, 13568);
  assert.equal(new Set(offers.map((o) => o.id)).size, offers.length);
  assert.ok(performance.now() - started < 1500);
});
