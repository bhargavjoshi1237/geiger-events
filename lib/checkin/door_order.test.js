import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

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
const { cleanBuyer, closedAtDoor, doorMenu, doorMethods, doorRecord, doorSaleProblem, doorSlots, doorTickets, paidOrder, priceDoorOrder, recordedOrder, stockProblem } = await import("./door_order.js");
const { packMetadata, unpackMetadata } = await import("../stripe/metadata_chunks.js");
const { taxFor } = await import("../events/tax.js");

const vat = (over = {}) => taxFor({ enabled: true, rates: [{ id: "v", name: "VAT", percent: 20, tickets: true, addons: true }], ...over });
const gala = (over = {}) => ({
  id: "ev", name: "Gala", status: "On Sale", payments: { currency: "gbp" },
  tickets: [{ id: "adult", name: "Adult", price: 45.5 }, { id: "child", name: "Child", price: 19.99, qty: 4 }],
  ...over,
});
const slots = {
  slotBooking: { enabled: true },
  slots: [
    { id: "am", label: "Morning", start: "2030-01-05T10:00", capacity: 5, priceDelta: -3, allowedTickets: ["adult"] },
    { id: "pm", label: "Evening", start: "2030-01-05T18:00", capacity: 0, priceDelta: 4 },
    { id: "off", label: "Closed", enabled: false },
  ],
  slotsSold: { am: 4 },
};
const RULES = { door: { on: true, cash: true, card: true, comp: false, online: true, requireEmail: false }, kiosk: { on: true, buy: true } };
const sale = (method, order, more = {}) => doorRecord({ method, total: order.total, comp: order.comp, staff: "Door 1", saleId: "s-1", ...more });
const sum = (items) => items.reduce((n, i) => n + i.amount * i.quantity, 0);

test("a door order costs what the event charges, tax included or added", () => {
  const added = priceDoorOrder(gala({ tax: vat() }), { ticketId: "adult", quantity: 2 });
  assert.deepEqual([added.total, added.quote.tax.amount], [109.2, 1820]);
  const inside = priceDoorOrder(gala({ tax: vat({ inclusive: true }) }), { ticketId: "adult", quantity: 2 });
  assert.deepEqual([inside.total, inside.quote.tax.amount], [91, 1517]);
  const yen = priceDoorOrder(gala({ payments: { currency: "jpy" }, tickets: [{ id: "a", name: "A", price: 1500 }] }), { ticketId: "a", quantity: 3 });
  assert.deepEqual([yen.total, yen.quote.currency, yen.quote.total], [4500, "jpy", 4500]);
});

test("a price the device sends is never read", () => {
  const order = priceDoorOrder(gala(), { ticketId: "adult", quantity: 1, price: 1, total: 1, unitPrice: 1 });
  assert.equal(order.total, 45.5);
});

test("the quantity rule counts, and Stripe is asked for exactly the total", () => {
  const event = gala({ tax: vat(), tickets: [{ id: "a", name: "A", price: 20 }], pricingRules: [{ kind: "quantity", config: { minQty: 4, applyPer: "ticket", adjustment: "flat", value: 5, direction: "decrease" } }] });
  const three = priceDoorOrder(event, { ticketId: "a", quantity: 3 });
  const four = priceDoorOrder(event, { ticketId: "a", quantity: 4 });
  assert.deepEqual([three.total, four.total], [72, 72]);
  const buyer = cleanBuyer({ name: "Ana", email: "ana@example.test" });
  assert.equal(sum(paidOrder(event, three, buyer, sale("online", three), packMetadata).items), 7200);
  assert.deepEqual(paidOrder(event, four, buyer, sale("online", four), packMetadata).items, [{ name: "A × 4 · Gala", amount: 7200, quantity: 1 }]);
});

test("how many one order may hold", () => {
  const event = gala({ tickets: [{ id: 7, name: "Seven", price: 5, rules: { maxPerOrder: 2 } }, { id: "adult", name: "Adult", price: 45.5 }] });
  assert.equal(priceDoorOrder(event, { ticketId: "7", quantity: "2" }).total, 10);
  for (const [ticketId, quantity, limit] of [["7", 3, 2], ["adult", 0, 10], ["adult", 11, 10], ["adult", -1, 10], ["adult", "x", 10]]) {
    const res = priceDoorOrder(event, { ticketId, quantity });
    assert.deepEqual([res.ok, res.status], [false, 400], `${ticketId} × ${quantity}`);
    assert.match(res.error, new RegExp(`up to ${limit} `));
  }
  for (const ticketId of ["gone", null]) assert.equal(priceDoorOrder(event, { ticketId, quantity: 1 }).status, 409);
});

test("an entry time is asked for, priced and limited", () => {
  const event = gala(slots);
  assert.deepEqual(doorSlots(event).map((s) => [s.id, s.left, s.delta, s.ticketIds]), [["am", 1, -3, ["adult"]], ["pm", null, 4, null]]);
  const at = (ticketId, quantity, slotId) => priceDoorOrder(event, { ticketId, quantity, slotId });
  assert.deepEqual([at("adult", 1).error, at("adult", 1).status], ["Choose an entry time.", 400]);
  assert.equal(at("adult", 1, "am").total, 42.5);
  assert.match(at("adult", 2, "am").error, /enough places left/);
  assert.match(at("child", 1, "am").error, /isn't available/);
  assert.match(at("adult", 1, "off").error, /isn't available/);
  const evening = at("adult", 2, "pm");
  assert.equal(evening.total, 99);
  const paid = paidOrder(event, evening, cleanBuyer({ name: "Ana", email: "ana@example.test" }), sale("online", evening), packMetadata);
  assert.equal(sum(paid.items), 9900);
  assert.deepEqual([paid.metadata.slotId, paid.metadata.price, paid.metadata.addons, paid.metadata.quantity], ["pm", "45.5", "4", "2"]);
});

test("the menu carries exact totals for every quantity and entry time", () => {
  const plain = doorMenu(gala({ tax: vat() }));
  const [adult, child] = plain.tickets;
  assert.equal(adult.totals["0"].length, 10);
  assert.deepEqual(adult.totals["0"][1], { total: 109.2, tax: 18.2, taxIncluded: false });
  assert.deepEqual([adult.left, child.left, child.problem], [null, 4, ""]);
  const timed = doorMenu(gala(slots), { problems: { child: "Numbered seats." } });
  assert.deepEqual(Object.keys(timed.tickets[0].totals).sort(), ["-3", "4"]);
  assert.equal(timed.tickets[0].totals["-3"][4].total, 212.5, "priced even though one place is left");
  assert.deepEqual(Object.keys(timed.tickets[1].totals), ["4"]);
  assert.equal(timed.tickets[1].problem, "Numbered seats.");
});

test("a kiosk leaves out hidden tickets and those behind an access code", () => {
  const event = gala({
    tickets: [{ id: "std", name: "Standard", price: 10 }, { id: "vip", name: "VIP", price: 90 }, { id: "crew", name: "Crew", price: 0, rules: { visibility: "hidden" } }],
    ticketRules: { accessCode: true }, accessCodes: [{ id: "c", code: "LETMEIN", ticketIds: ["vip"] }],
  });
  assert.deepEqual(doorTickets(event).map((t) => t.id), ["std", "vip", "crew"]);
  assert.deepEqual(doorTickets(event, { kiosk: true }).map((t) => t.id), ["std"]);
  assert.equal(priceDoorOrder(event, { ticketId: "vip", quantity: 1, kiosk: true }).status, 409);
  assert.equal(priceDoorOrder(event, { ticketId: "vip", quantity: 1 }).total, 90);
});

test("which ways to pay are open", () => {
  assert.deepEqual(doorMethods(RULES, { online: true }), ["cash", "online", "card"]);
  assert.deepEqual(doorMethods(RULES), ["cash", "card"], "no Stripe account, no Stripe");
  assert.deepEqual(doorMethods(RULES, { kiosk: true, online: true }), ["online"]);
  assert.deepEqual(doorMethods(RULES, { kiosk: true }), []);
  assert.deepEqual(doorMethods(null, { online: true }), []);
});

test("why this event can't sell at the door", () => {
  assert.equal(closedAtDoor(gala(), RULES), "");
  assert.equal(closedAtDoor(gala(), RULES, { kiosk: true }), "");
  assert.match(closedAtDoor(gala(), { door: { on: false } }), /turned off/);
  for (const off of [{ on: true, buy: false }, { on: false, buy: true }]) assert.match(closedAtDoor(gala(), { ...RULES, kiosk: off }, { kiosk: true }), /doesn't sell/);
  assert.match(closedAtDoor(gala({ status: "Draft" }), RULES), /isn't published/);
  assert.match(closedAtDoor(gala({ status: "Cancelled" }), RULES), /cancelled/);
  const approved = gala({ rsvp: { requireApproval: true } });
  assert.equal(closedAtDoor(approved, RULES), "", "staff decide on the spot");
  assert.match(closedAtDoor(approved, RULES, { kiosk: true }), /approves each guest/);
});

test("why a sale is refused before anything is booked", () => {
  const methods = ["cash", "card"];
  const ask = (more, rules = RULES) => doorSaleProblem(rules, { methods, method: "cash", total: 10, buyer: cleanBuyer({}), ...more });
  assert.equal(ask({}), "");
  assert.match(ask({ method: "gold" }), /Choose how/);
  assert.match(ask({ method: "comp" }), /turned off/);
  assert.match(ask({ method: "comp", total: 0 }), /turned off/, "giving tickets away needs its own switch");
  assert.match(ask({ method: "online" }), /Stripe aren't available/);
  assert.equal(ask({ method: "", total: 0 }), "", "a free ticket needs no payment");
  assert.match(ask({ buyer: cleanBuyer({ email: "ana@home" }) }), /doesn't look right/);
  assert.match(ask({}, { door: { ...RULES.door, requireEmail: true } }), /Enter an email/);
  assert.match(ask({ methods: ["online"], method: "online", kiosk: true }), /Enter an email/);
  assert.equal(ask({ methods: ["online"], method: "online", kiosk: true, buyer: cleanBuyer({ email: "ana@example.test" }) }), "Enter your name.");
});

test("tickets that ran out can't be sold", () => {
  const event = gala({ ticketSold: { child: 3 } });
  assert.equal(stockProblem(event, { ticketId: "child", qty: 1 }), "");
  assert.match(stockProblem(event, { ticketId: "child", qty: 2 }), /aren't enough/);
  assert.match(stockProblem(gala({ capacity: 10, sold: 9 }), { ticketId: "adult", qty: 2 }), /aren't enough/);
});

test("the order says how it was settled, by whom, and only Stripe sales leave out the sale number", () => {
  const event = gala({ tax: vat() });
  const order = priceDoorOrder(event, { ticketId: "adult", quantity: 2 });
  assert.deepEqual(sale("cash", order), { method: "cash", staff: "Door 1", sale: "s-1" });
  assert.deepEqual(sale("online", order, { kiosk: true }), { method: "online", staff: "Door 1", kiosk: true });
  const booked = recordedOrder(event, order, cleanBuyer({ name: "  ", email: " ANA@Example.test " }), sale("cash", order));
  assert.deepEqual([booked.name, booked.email, booked.ticket, booked.price, booked.quantity], ["Walk-in", "ana@example.test", "Adult", 45.5, 2]);
  assert.equal(booked.quote.total, 109.2);
  assert.deepEqual([booked.quote.record.currency, booked.quote.record.tax.amount, booked.quote.record.door.method], ["gbp", 18.2, "cash"]);
  const paid = paidOrder(event, order, cleanBuyer({ name: "Ana", email: "ana@example.test" }), sale("online", order), packMetadata);
  assert.equal(sum(paid.items), 10920);
  assert.equal(paid.currency, "gbp");
  const back = unpackMetadata(paid.metadata, "quote");
  assert.deepEqual([back.total, back.record.door], [10920, { method: "online", staff: "Door 1" }]);
});

test("given away means nothing is owed and nothing is taxed; a free ticket is called free", () => {
  const event = gala({ ...slots, tax: vat() });
  const gift = priceDoorOrder(event, { ticketId: "adult", quantity: 2, slotId: "pm", comp: true });
  assert.deepEqual([gift.total, gift.unit, gift.quote.tax.amount], [0, 0, 0]);
  assert.equal(sale("comp", gift).method, "comp");
  const booked = recordedOrder(event, gift, cleanBuyer({ name: "Ana" }), sale("comp", gift));
  assert.deepEqual([booked.price, booked.addons, booked.slotId, booked.quote.total], [0, 0, "pm", 0]);
  const free = priceDoorOrder(gala({ tickets: [{ id: "f", name: "Free", price: 0 }] }), { ticketId: "f", quantity: 1 });
  assert.equal(sale("cash", free).method, "free");
});
