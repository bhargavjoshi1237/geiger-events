import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildPriceTiers,
  buildSeatTiers,
  OPEN_COLOR,
  openColors,
  PRICE_SCALE,
  seatSales,
  sectionOpenings,
  ticketForSeat,
  ticketsBySection,
  UNPRICED,
} from "./price_tiers.js";

const TICKETS = [
  { id: "t1", name: "Premium", price: 250 },
  { id: "t2", name: "Gold", price: 120 },
  { id: "t3", name: "Silver", price: 80 },
  { id: "t4", name: "Bronze", price: 45 },
];

const SECTIONS = [
  { id: "a", kind: "seated" },
  { id: "b", kind: "seated" },
  { id: "c", kind: "seated" },
  { id: "d", kind: "seated" },
  { id: "e", kind: "seated" },
];

const MAP = { a: "t1", b: "t2", c: "t2", d: "t3", e: "t4" };

test("distinct prices become bands, dearest first", () => {
  const { legend } = buildPriceTiers(SECTIONS, MAP, TICKETS);
  assert.deepEqual(
    legend.map((l) => l.price),
    [250, 120, 80, 45],
  );
  assert.equal(legend[0].key, PRICE_SCALE[0].key);
  assert.equal(legend[3].key, PRICE_SCALE[3].key);
});

test("sections sharing a price share a colour", () => {
  const { colorBySectionId } = buildPriceTiers(SECTIONS, MAP, TICKETS);
  assert.equal(colorBySectionId.b.key, colorBySectionId.c.key);
  assert.notEqual(colorBySectionId.a.key, colorBySectionId.b.key);
});

test("an unmapped section reads as unpriced, not as another band", () => {
  const { colorBySectionId, legend } = buildPriceTiers(SECTIONS, { a: "t1" }, TICKETS);
  assert.equal(colorBySectionId.a.key, PRICE_SCALE[0].key);
  assert.equal(colorBySectionId.b.key, UNPRICED.key);
  assert.equal(legend.length, 1);
});

test("the legend counts the sections in each band", () => {
  const { legend } = buildPriceTiers(SECTIONS, MAP, TICKETS);
  const gold = legend.find((l) => l.price === 120);
  assert.equal(gold.sections, 2);
});

test("a band named by a single ticket carries that name", () => {
  const { legend } = buildPriceTiers(SECTIONS, MAP, TICKETS);
  assert.equal(legend.find((l) => l.price === 250).label, "Premium");
});

test("two tickets at the same price leave the band unnamed", () => {
  const tickets = [
    { id: "t1", name: "Adult", price: 50 },
    { id: "t2", name: "Senior", price: 50 },
  ];
  const { legend } = buildPriceTiers(
    [
      { id: "a", kind: "seated" },
      { id: "b", kind: "seated" },
    ],
    { a: "t1", b: "t2" },
    tickets,
  );
  assert.equal(legend.length, 1);
  assert.equal(legend[0].label, "");
  assert.equal(legend[0].sections, 2);
});

test("more distinct prices than bands share the cheapest colour", () => {
  // Sized off the scale, not a literal: lengthening PRICE_SCALE must not turn
  // this into a test of nothing.
  const count = PRICE_SCALE.length + 3;
  const many = Array.from({ length: count }, (_, i) => ({ id: `s${i}`, kind: "seated" }));
  const tickets = many.map((_, i) => ({ id: `t${i}`, name: `T${i}`, price: count * 100 - i * 100 }));
  const map = Object.fromEntries(many.map((s, i) => [s.id, `t${i}`]));

  const { colorBySectionId, legend } = buildPriceTiers(many, map, tickets);
  assert.equal(legend.length, count);
  const last = PRICE_SCALE[PRICE_SCALE.length - 1].key;
  assert.equal(colorBySectionId[`s${PRICE_SCALE.length - 1}`].key, last);
  assert.equal(colorBySectionId[`s${count - 1}`].key, last);
});

test("empty input degrades rather than throwing", () => {
  const empty = buildPriceTiers();
  assert.deepEqual(empty.legend, []);
  assert.deepEqual(empty.colorBySectionId, {});
  assert.deepEqual(buildPriceTiers([], {}, []).legend, []);
});

test("a free ticket is a real band, not treated as unpriced", () => {
  const { colorBySectionId, legend } = buildPriceTiers(
    [{ id: "a", kind: "seated" }],
    { a: "free" },
    [{ id: "free", name: "Free entry", price: 0 }],
  );
  assert.equal(legend.length, 1);
  assert.equal(legend[0].price, 0);
  assert.notEqual(colorBySectionId.a.key, UNPRICED.key);
});

// Section a: row 1 is Stalls except its last seat, row 2 keeps the section's own ticket. Section b is all Circle.
const LEVELLED = {
  sectionTiers: { a: "t4", b: "t4", pit: "t3" },
  levels: [
    { id: "stalls", name: "Stalls", color: "#111111", ticketIds: ["t2", "t3"] },
    { id: "circle", name: "Circle", color: "#222222", ticketIds: ["t1"] },
    { id: "spare", name: "Spare", color: "#333333", ticketIds: ["t1"] },
  ],
};
const PAINT = [
  { sectionId: "a", rowLabel: "1", seatId: null, levelId: "stalls" },
  { sectionId: "a", rowLabel: "1", seatId: "a1-3", levelId: "circle" },
  { sectionId: "b", rowLabel: null, seatId: null, levelId: "circle" },
];
const chair = (sectionId, rowLabel, n, extra = {}) => ({ id: `${sectionId}${rowLabel}-${n}`, sectionId, rowLabel, seatLabel: String(n), kind: "standard", ...extra });
const CHAIRS = [1, 2, 3].map((n) => chair("a", "1", n)).concat(chair("a", "2", 1), chair("b", "1", 1), chair("b", "1", 2));
const PLACES = [{ id: "a", kind: "seated" }, { id: "b", kind: "seated" }, { id: "pit", kind: "ga" }];

test("a chair sells under its level's tickets, or its section's own", () => {
  const saleOf = seatSales({ seating: LEVELLED, paint: PAINT, tickets: TICKETS });
  const [first, , corner, plain] = CHAIRS;
  assert.deepEqual([saleOf(first).level.id, saleOf(first).low, saleOf(first).several], ["stalls", 80, true]);
  assert.deepEqual(saleOf(first).tickets.map((t) => t.id), ["t2", "t3"]);
  assert.deepEqual([saleOf(corner).level.id, saleOf(corner).several], ["circle", false]);
  assert.deepEqual([saleOf(plain).level, saleOf(plain).low], [null, 45]);
  assert.equal(saleOf(CHAIRS[4]), saleOf(CHAIRS[5]));
});

test("a chair none of the tickets sells has no sale", () => {
  const saleOf = seatSales({ seating: LEVELLED, paint: PAINT, tickets: [TICKETS[2]] });
  assert.deepEqual(saleOf(CHAIRS[0]).tickets.map((t) => t.id), ["t3"]);
  assert.equal(saleOf(CHAIRS[0]).several, false);
  assert.equal(saleOf(CHAIRS[2]), null);
  assert.equal(saleOf(CHAIRS[3]), null);
});

test("a chosen ticket counts only where the chair offers it", () => {
  const sale = seatSales({ seating: LEVELLED, paint: PAINT, tickets: TICKETS })(CHAIRS[0]);
  assert.equal(ticketForSeat(sale, "t3").id, "t3");
  assert.equal(ticketForSeat(sale, "t1").id, "t2");
  assert.equal(ticketForSeat(sale, undefined).id, "t2");
  assert.equal(ticketForSeat(null, "t2"), null);
});

test("a section shows its lowest open price, and keeps one once it has sold out", () => {
  const saleOf = seatSales({ seating: LEVELLED, paint: PAINT, tickets: TICKETS });
  const openings = (gone) => sectionOpenings(CHAIRS, { saleOf, isOpen: (s) => !gone.includes(s.id) });
  assert.deepEqual(openings([]).get("a"), { open: 4, low: 45, several: true });
  assert.deepEqual(openings([]).get("b"), { open: 2, low: 250, several: false });
  assert.deepEqual(openings(["a2-1", "a1-1", "a1-2"]).get("a"), { open: 1, low: 250, several: false });
  assert.deepEqual(openings(["b1-1", "b1-2"]).get("b"), { open: 0, low: 250, several: false });
});

test("levels colour the chairs, and a section takes its most common one", () => {
  const saleOf = seatSales({ seating: LEVELLED, paint: PAINT, tickets: TICKETS });
  const tiers = buildSeatTiers({ sections: PLACES, seats: CHAIRS, seating: LEVELLED, saleOf, tickets: TICKETS });
  assert.equal(tiers.colorBySectionId.a.hex, "#111111");
  assert.equal(tiers.colorBySectionId.b.hex, "#222222");
  assert.equal(tiers.colorOf(CHAIRS[0]), "#111111");
  assert.equal(tiers.colorOf(CHAIRS[2]), "#222222");
  assert.ok(tiers.colorOf(CHAIRS[3]));
  assert.deepEqual(tiers.legend.slice(0, 2).map((l) => [l.label, l.price, l.several]), [["Stalls", 80, true], ["Circle", 250, false]]);
  assert.deepEqual(tiers.legend.slice(2).map((l) => l.price), [80, 45]);
});

test("without a painted level, everything on sale shares one colour", () => {
  const sections = [...SECTIONS, { id: "f", kind: "seated" }];
  const seats = sections.map((s) => chair(s.id, "1", 1));
  for (const levels of [undefined, LEVELLED.levels]) {
    const seating = { sectionTiers: MAP, levels };
    const tiers = buildSeatTiers({ sections, seats, seating, saleOf: seatSales({ seating, tickets: TICKETS }), tickets: TICKETS });
    assert.equal(tiers.colorOf, null);
    assert.deepEqual(tiers.legend, []);
    assert.deepEqual([...new Set(SECTIONS.map((s) => tiers.colorBySectionId[s.id].hex))], [OPEN_COLOR]);
    assert.equal(tiers.colorBySectionId.f.key, UNPRICED.key);
    assert.equal(tiers.priceBySectionId.a, 250);
  }
});

test("only what a buyer can still get has a colour", () => {
  const seating = { sectionTiers: { a: "t1", b: "t2", pit: "t3" } };
  const saleOf = seatSales({ seating, tickets: TICKETS });
  const tiers = buildSeatTiers({ sections: PLACES, seats: CHAIRS, seating, saleOf, tickets: TICKETS });
  const colors = (isOpen, openZoneIds) => openColors({ seats: CHAIRS, tiers, isOpen, openZoneIds });

  const all = colors(() => true, ["pit"]);
  assert.deepEqual(Object.keys(all.colorBySectionId).sort(), ["a", "b", "pit"]);
  assert.deepEqual(all.legend, tiers.legend);

  // Section a and the standing zone have sold out.
  const some = colors((s) => s.sectionId === "b", []);
  assert.deepEqual(some, { colorBySectionId: { b: { hex: OPEN_COLOR } }, legend: [] });
  assert.deepEqual(colors(() => false, []), { colorBySectionId: {}, legend: [] });
});

test("a section with levels takes the colour of what's left in it, not of what sold out", () => {
  const saleOf = seatSales({ seating: LEVELLED, paint: PAINT, tickets: TICKETS });
  const tiers = buildSeatTiers({ sections: PLACES, seats: CHAIRS, seating: LEVELLED, saleOf, tickets: TICKETS });
  assert.equal(tiers.colorBySectionId.a.hex, "#111111");
  // Only the Circle corner of the Stalls row is still open.
  const left = openColors({ seats: CHAIRS, tiers, isOpen: (s) => s.id === "a1-3" });
  assert.deepEqual(left.colorBySectionId, { a: { hex: "#222222" } });
  assert.deepEqual(left.legend.map((l) => l.label), ["Circle"]);
});

test("a plan drawn without its chairs still knows each section's tickets", () => {
  const bySection = ticketsBySection({ sections: PLACES, seating: LEVELLED, paint: PAINT });
  assert.deepEqual(bySection.get("a"), ["t4", "t2", "t3", "t1"]);
  assert.deepEqual(bySection.get("b"), ["t1"]);
  assert.deepEqual(bySection.get("pit"), ["t3"]);
  assert.deepEqual(ticketsBySection({ sections: PLACES, seating: { sectionTiers: { a: 7 } } }).get("a"), ["7"]);
});
