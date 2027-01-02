import assert from "node:assert/strict";
import test from "node:test";

import { seatPricing } from "../seating/levels.js";
import { priceSeason, seasonClosed, seasonMap, splitSeason } from "./season.js";

const NOW = new Date("2027-01-10T12:00:00Z");
const TICKETS = [{ id: "std", name: "Standard", price: 50 }, { id: "vip", name: "VIP", price: 99.99 }];
const game = (id, date, over = {}) => ({
  id, name: `Game ${id}`, date, time: "19:00", timezone: "UTC", status: "On Sale", payments: { currency: "usd" }, tickets: TICKETS,
  seating: { seatMapId: "map", sectionTiers: { a: "std", b: "vip" } }, ...over,
});
const A = { seatId: "s1", sectionId: "a", rowLabel: "1" };
const B = { seatId: "s2", sectionId: "b", rowLabel: "1" };
const season = { name: "All games", percent: 20, status: "On sale" };

test("only upcoming events on the same map are covered, earliest first, and the rest say why", () => {
  const events = [
    game("late", "2027-03-01"),
    game("past", "2027-01-02"),
    game("other", "2027-02-02", { seating: { seatMapId: "elsewhere", sectionTiers: {} } }),
    game("soon", "2027-02-01"),
    game("euro", "2027-02-03", { payments: { currency: "eur" } }),
    game("draft", "2027-02-04", { status: "Draft" }),
    game("ask", "2027-02-05", { regSettings: { requireApproval: true } }),
    game("open", "2027-01-20", { seating: {} }),
    game("secret", "2027-02-06", { visibility: "Private" }),
  ];
  const { covered, left } = splitSeason(events, NOW);
  assert.deepEqual(covered.map((e) => e.id), ["soon", "late"]);
  assert.deepEqual(Object.fromEntries(left.map(({ event, reason }) => [event.id, reason])), {
    past: "This event has started.",
    other: "This event uses a different seat map.",
    euro: "This event sells in another currency.",
    draft: "This event isn't on sale yet.",
    ask: "This event approves each guest first.",
    open: "This event has no seat map.",
    secret: "This event is private.",
  });
});

test("a season sells only while it's on sale and at least two events are left", () => {
  const two = [game("a", "2027-02-01"), game("b", "2027-02-02")];
  assert.equal(seasonClosed(season, two, NOW), "");
  assert.match(seasonClosed(season, two.slice(1), NOW), /enough upcoming events/);
  assert.match(seasonClosed({ ...season, status: "Draft" }, two, NOW), /isn't on sale yet/);
  assert.match(seasonClosed({ ...season, opensAt: "2027-01-11T00:00:00Z" }, two, NOW), /isn't on sale yet/);
  assert.match(seasonClosed({ ...season, closesAt: "2027-01-10T12:00:00Z" }, two, NOW), /no longer/);
});

test("each event is charged its own price less the percentage, with its own tax, to the cent", () => {
  const covered = [
    game("z", "2027-02-01", { tax: { inclusive: false, rates: [{ id: "s", name: "Sales tax", percent: 10, tickets: true }] } }),
    game("a", "2027-02-02", { tickets: [{ id: "std", name: "Standard", price: 30 }, TICKETS[1]] }),
  ];
  const price = priceSeason({ season, covered, seats: [A, B] });
  // 20% off 50 + 99.99 is 40 + 79.99, and off 30 + 99.99 is 24 + 79.99.
  assert.deepEqual(price.parts.map((p) => [p.eventId, p.tickets]), [["a", 10399], ["z", 11999]]);
  assert.equal(price.tickets, 10399 + 11999);
  assert.deepEqual([price.tax, price.total], [1200, price.tickets + 1200]);
  assert.deepEqual(price.parts.map((p) => p.quote.record.tax?.amount), [undefined, 12]);
  assert.equal(price.saved, 5000 + 9999 + 3000 + 9999 - price.tickets);
  for (const part of price.parts) {
    assert.equal(part.ticketId, null);
    assert.deepEqual(part.lines.map((l) => [l.ticketId, l.qty, l.seatIds]), [["std", 1, ["s1"]], ["vip", 1, ["s2"]]]);
    assert.equal(Math.round(part.quote.total * 100), part.total);
    assert.equal(part.quote.unlocked, true);
  }
  const one = priceSeason({ season, covered, seats: [A] }).parts[0];
  assert.deepEqual([one.ticketId, one.price, one.lines, one.ticket], ["std", 24, null, "Standard"]);
});

test("a seat one event doesn't sell, or keeps behind an access code, isn't sold for the season", () => {
  const gated = { ticketRules: { accessCode: true }, accessCodes: [{ code: "X", ticketIds: ["vip"] }] };
  const covered = [game("a", "2027-02-01"), game("b", "2027-02-02", gated)];
  assert.equal(priceSeason({ season, covered, seats: [B] }), null);
  assert.ok(priceSeason({ season, covered, seats: [A] }));
  assert.deepEqual(Object.keys(seasonMap({ covered, percent: 20 }).seating.sectionTiers), ["a"]);
});

test("a standing area is left out, so its price never stands for a seat", () => {
  const map = seasonMap({ covered: [game("a", "2027-02-01"), game("b", "2027-02-02")], paint: { a: [{ sectionId: "a", rowLabel: null, seatId: null, levelId: "x" }] }, percent: 20, standing: new Set(["a"]) });
  assert.deepEqual([Object.keys(map.seating.sectionTiers), map.tickets.length, map.paint], [["b"], 1, []]);
});

test("the map the buyer sees prices every chair as the order will", () => {
  const levels = [{ id: "best", name: "Best rows", ticketIds: ["vip"] }, { id: "off", name: "Off sale", ticketIds: [] }];
  const covered = [game("a", "2027-02-01", { seating: { seatMapId: "map", sectionTiers: { a: "std", b: "vip" }, levels } }), game("b", "2027-02-02")];
  const paint = { a: [{ sectionId: "a", rowLabel: "2", seatId: null, levelId: "best" }, { sectionId: "a", rowLabel: null, seatId: "s9", levelId: "off" }] };
  const chairs = [A, B, { seatId: "s3", sectionId: "a", rowLabel: "2" }, { seatId: "s9", sectionId: "a", rowLabel: "2" }];
  const map = seasonMap({ covered, paint, percent: 20, rowOf: new Map([["s9", { sectionId: "a", rowLabel: "2" }]]) });
  const shown = seatPricing({ seating: map.seating, paint: map.paint, tickets: map.tickets });
  for (const seat of chairs) {
    const [id] = shown.ticketIdsOf(seat);
    const order = priceSeason({ season, covered, paint, seats: [seat] });
    assert.equal(id ? Math.round(map.tickets.find((t) => t.id === id).price * 100) : null, order ? order.tickets : null, seat.seatId);
  }
  assert.equal(shown.ticketIdsOf(chairs[3]).length, 0);
});
