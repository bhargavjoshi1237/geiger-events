import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => ({ url: `data:text/javascript,${encodeURIComponent(body)}`, shortCircuit: true });
// discounts.js brings the browser's database client with it, which pricing never calls.
const clients = {
  "./client": "export const createClient=()=>null;",
  "./events": "export const isSupabaseConfigured=()=>false;",
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(clients, specifier) && context.parentURL?.endsWith("/lib/supabase/discounts.js")) return js(clients[specifier]);
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { priceCheckout } = await import("./checkout_pricing.js");
const { orderTotal } = await import("./sale_checks.js");
const { linesDiscount } = await import("./line_pricing.js");
const { linesFromSeats } = await import("../orders/lines.js");
const { derivePricing } = await import("../../components/internal/screens/events/public_page/checkout/pricing.js");

const MAP = "map-1";
const seat = (seatId, over = {}) => ({ seatId, sectionId: "stalls", rowLabel: "A", seatMapId: MAP, kind: "standard", active: true, standing: false, ...over });
const SEATS = [seat("s1"), seat("s2"), seat("s3")];
const PAINT = [
  { sectionId: "stalls", rowLabel: "A", seatId: null, levelId: "gold" },
  { sectionId: "stalls", rowLabel: null, seatId: null, levelId: "silver" },
];

const show = (over = {}) => ({
  tickets: [
    { id: "adult", name: "Adult", price: 45, discountIds: ["ten", "flat"] },
    { id: "child", name: "Child", price: 20.5, discountIds: ["flat"] },
    { id: "senior", name: "Senior", price: 30 },
  ],
  seating: {
    seatMapId: MAP,
    sectionTiers: { balcony: "senior" },
    levels: [{ id: "gold", ticketIds: ["adult", "child"] }, { id: "silver", ticketIds: ["senior"] }],
  },
  ...over,
});

const MIX = { s1: "child", s2: "adult", s3: "adult" };
const server = (event, input, seats = SEATS, paint = PAINT) => priceCheckout(event, { ticketId: "adult", ...input }, { seats, paint });

// The same order as the page would price it: what the buyer picked, as lines.
function page(event, { seatTickets = {}, seats = SEATS, ticketId = "adult", ...over } = {}) {
  const chosen = Object.fromEntries(seats.map((s) => [s.seatId, seatTickets[s.seatId] ?? ticketId]));
  const lines = linesFromSeats(seats.map((s) => s.seatId), chosen, event.tickets);
  return derivePricing({
    event,
    ticket: event.tickets.find((t) => t.id === lines[0].ticketId),
    lines,
    qty: seats.length,
    slotId: null,
    selections: {},
    purSelections: {},
    appliedDiscount: null,
    donationAmount: 0,
    remaining: 100,
    ...over,
  });
}

const serverTotal = (event, priced, { code = null, donation = 0 } = {}) =>
  orderTotal({
    ticketSubtotal: priced.ticketSubtotal,
    addonUnit: priced.addonUnit,
    qty: priced.qty,
    discount: code ? linesDiscount(event, code, priced) : 0,
    donation,
    mixed: true,
  }).total;

const EARLY = { ticketRules: { earlybird: true }, earlybird: { mode: "percent", percent: 10 } };
const TEN = { ok: true, id: "ten", code: "TEN", discountType: "percent", value: 10, applyPer: "order", maxDiscount: null };

test("seats under several tickets become lines at the event's prices", () => {
  const priced = server(show(), { seatTickets: MIX });
  assert.equal(priced.ok, true);
  assert.deepEqual(priced.lines, [
    { ticketId: "adult", name: "Adult", qty: 2, price: 45, unit: 45, seatIds: ["s2", "s3"] },
    { ticketId: "child", name: "Child", qty: 1, price: 20.5, unit: 20.5, seatIds: ["s1"] },
  ]);
  assert.equal(priced.ticketName, "2 × Adult, 1 × Child");
  assert.deepEqual([priced.ticketId, priced.qty, priced.ticketSubtotal, priced.price], [null, 3, 110.5, 36.83]);
});

test("one ticket through a level is an ordinary order", () => {
  for (const input of [{}, { seatTickets: { s1: "adult", s2: "adult" } }]) {
    const priced = server(show(), input);
    assert.deepEqual([priced.lines, priced.ticketId, priced.ticketName, priced.price, priced.qty, priced.ticketSubtotal], [null, "adult", "Adult", 45, 3, 135]);
  }
  // Every seat switched to the same other ticket: the order is for that one, whatever ticketId says.
  const child = server(show(), { seatTickets: { s1: "child", s2: "child", s3: "child" } });
  assert.deepEqual([child.lines, child.ticketId, child.ticketSubtotal], [null, "child", 61.5]);
});

test("without levels a section still sells its own ticket", () => {
  const balcony = [seat("b1", { sectionId: "balcony" })];
  assert.equal(server(show(), { ticketId: "senior" }, balcony, []).ticketSubtotal, 30);
  assert.equal(server(show(), { ticketId: "adult" }, balcony, []).status, 409);
});

test("a ticket the seat's level doesn't offer is refused", () => {
  for (const input of [{ seatTickets: { s1: "senior" } }, { ticketId: "senior" }, { ticketId: null }, { seatTickets: { s1: "nope" } }, { seatTickets: { s1: { id: "adult" } } }]) {
    const refused = server(show(), input);
    assert.deepEqual([refused.ok, refused.status], [false, 409]);
  }
  // Row B is painted Silver through its section.
  assert.equal(server(show(), {}, [seat("s1", { rowLabel: "B" })]).status, 409);
  // The level still lists a ticket the event no longer has.
  const event = show();
  event.tickets = event.tickets.filter((t) => t.id !== "child");
  assert.equal(server(event, { seatTickets: MIX }).status, 409);
});

test("seats can't be paid for at a bundle's price", () => {
  const event = show({ ticketRules: { bundles: true }, bundles: [{ id: "b", name: "Deal", price: 1, items: [{ ticketId: "child", qty: 1 }] }] });
  assert.equal(server(event, { bundleId: "b" }).status, 409);
});

test("a stand can't be booked at a bundle's price", () => {
  const event = { tickets: show().tickets, ticketRules: { bundles: true }, bundles: [{ id: "b", name: "Deal", price: 1, items: [{ ticketId: "child", qty: 1 }] }], expo: { pricing: "tiers", boothTiers: { b1: "adult" } } };
  const book = (input) => priceCheckout(event, { ticketId: "adult", quantity: 1, ...input }, { booths: [{ boothId: "b1" }] });
  assert.equal(book({}).ok, true);
  assert.equal(book({ bundleId: "b" }).status, 409);
});

test("a bundle order keeps no ticket id from the browser", () => {
  const event = { tickets: show().tickets, ticketRules: { bundles: true }, bundles: [{ id: "b", name: "Deal", price: 1, enabled: true, items: [{ ticketId: "child", qty: 1 }] }] };
  const priced = priceCheckout(event, { ticketId: "adult", bundleId: "b", quantity: 1 });
  assert.deepEqual([priced.ok, priced.ticketId], [true, null]);
});

test("extras are offered only when every ticket in the order would get them", () => {
  const offerings = [
    { id: "o1", name: "Drink", enabled: true, appliesTo: "all", selectionType: "single", options: [{ id: "x", label: "Wine", price: 6 }] },
    { id: "o2", name: "Booklet", enabled: true, appliesTo: ["Adult"], selectionType: "single", options: [{ id: "y", label: "Print", price: 4 }] },
  ];
  const selections = [{ offering: "Drink", choices: [{ label: "Wine", price: 0 }] }, { offering: "Booklet", choices: [{ label: "Print" }] }];
  assert.equal(server(show({ offerings }), { selections }).addonUnit, 10);
  assert.equal(server(show({ offerings }), { selections, seatTickets: MIX }).addonUnit, 6);

  const purchasables = [{ id: "p1", name: "Parking", price: 5 }, { id: "p2", name: "Lounge", price: 9, showIf: { tickets: ["adult"] } }];
  const wanted = { purchasables: [{ id: "p1", quantity: 1 }, { id: "p2", quantity: 1 }] };
  assert.equal(server(show({ purchasables }), wanted).addonUnit, 14);
  assert.deepEqual(server(show({ purchasables }), { ...wanted, seatTickets: MIX }).purchasables.map((p) => p.id), ["p1"]);

  const slots = [{ id: "am", label: "Morning", priceDelta: 3 }, { id: "pm", label: "Evening", allowedTickets: ["adult"] }];
  const timed = show({ slots, slotBooking: { enabled: true } });
  assert.equal(server(timed, { slotId: "am", seatTickets: MIX }).addonUnit, 3);
  assert.equal(server(timed, { slotId: "pm" }).ok, true);
  assert.equal(server(timed, { slotId: "pm", seatTickets: MIX }).status, 409);
  assert.deepEqual(page(timed, { seatTickets: MIX }).bookableSlots.map((s) => s.id), ["am"]);
});

test("a mixed order gets no group discount and isn't split per attendee", () => {
  const event = show({ ticketRules: { groupPurchase: true }, groupPurchase: { minSeats: 2, discountPercent: 50 } });
  const attendees = SEATS.map((s) => ({ name: s.seatId, email: `${s.seatId}@example.test` }));
  assert.equal(server(event, { attendees }).isGroup, true);
  const mixed = server(event, { attendees, seatTickets: MIX });
  assert.deepEqual([mixed.isGroup, mixed.attendees], [false, null]);
  const shown = page(event, { seatTickets: MIX });
  assert.deepEqual([shown.isGroup, shown.groupDiscount, shown.total], [false, 0, 110.5]);
});

test("the page and the server reach the same total on a mixed order", () => {
  const event = show({
    ...EARLY,
    purchasables: [{ id: "p1", name: "Parking", price: 5 }],
    donation: { enabled: true },
  });
  const priced = server(event, { seatTickets: MIX, purchasables: [{ id: "p1", quantity: 1 }] });
  const shown = page(event, { seatTickets: MIX, purSelections: { p1: true }, appliedDiscount: TEN, donationAmount: 7 });

  // Early bird: 2 × 40.50 and 1 × 18.45. TEN counts the two adults with their parking: 10% of 91.
  assert.deepEqual(priced.lines.map((l) => l.unit), [40.5, 18.45]);
  assert.equal(priced.ticketSubtotal, 99.45);
  assert.equal(shown.discountAmount, 9.1);
  assert.equal(shown.total, 112.35);
  assert.equal(serverTotal(event, priced, { code: TEN, donation: 7 }), shown.total);
  assert.deepEqual(shown.lines, priced.lines);
  assert.equal(shown.ticketSubtotal, priced.ticketSubtotal);
  assert.equal(Math.round(shown.ebReduction * 3 * 100) / 100, 11.05);
});

test("a code counts only the lines whose ticket accepts it", () => {
  const both = { ...TEN, id: "flat", discountType: "flat", value: 4, applyPer: "ticket" };
  const code = (event, applied) => page(event, { seatTickets: MIX, appliedDiscount: applied }).discountAmount;
  assert.equal(code(show(), TEN), 9);
  assert.equal(code(show(), both), 12);
  assert.equal(code(show(), { ...TEN, value: 50, maxDiscount: 15 }), 15);
  // Never more than the lines it counts.
  assert.equal(code(show(), { ...TEN, discountType: "flat", value: 500 }), 90);
  assert.equal(code(show(), { ...TEN, id: "other" }), 0);
  assert.equal(code(show({ discountSettings: { enabled: false } }), TEN), 0);
  assert.deepEqual(page(show(), { seatTickets: MIX }).ticketCouponIds, ["ten", "flat"]);
});

test("a code can leave add-ons out of what it counts", () => {
  const event = (appliesTo) => show({ discountSettings: { appliesTo }, purchasables: [{ id: "p1", name: "Parking", price: 5 }] });
  const off = (appliesTo) => page(event(appliesTo), { seatTickets: MIX, purSelections: { p1: true }, appliedDiscount: TEN }).discountAmount;
  assert.equal(off("order"), 10);
  assert.equal(off("tickets"), 9);
});

test("without lines the page prices a ticket as before", () => {
  const event = show({ ...EARLY });
  const ticket = event.tickets[0];
  const base = { event, ticket, qty: 2, slotId: null, selections: {}, purSelections: {}, appliedDiscount: { ...TEN, maxDiscount: 50 }, donationAmount: 3, remaining: 50 };
  const shown = derivePricing(base);
  assert.deepEqual([shown.lines, shown.price, shown.effPrice, shown.ebReduction, shown.ticketSubtotal, shown.discountAmount, shown.total, shown.maxQty], [null, 45, 40.5, 4.5, 81, 8.1, 75.9, 10]);
  // A pick with a single line is that ticket's order.
  assert.deepEqual(derivePricing({ ...base, lines: [{ ticketId: "adult", name: "Adult", qty: 2, price: 45, seatIds: ["s1", "s2"] }] }), shown);
});
