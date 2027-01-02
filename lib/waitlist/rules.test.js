import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith("@/") ? next(new URL(`${specifier.slice(2)}.js`, root).href, context) : next(specifier, context),
});
const { bookingPrice, holdEnds, joinProblem, mayHold, waitlistRules, waitlistTickets } = await import("./rules.js");

const event = (extra = {}) => ({
  id: "e1", status: "On sale", capacity: 100, sold: 100, date: "2027-03-01", time: "19:00", timezone: "Europe/London",
  tickets: [{ id: "a", name: "Adult", price: 20, qty: 0 }, { id: "c", name: "Child", price: 5, qty: 0 }],
  ...extra,
});
const ids = (e) => waitlistTickets(e).map((t) => t.id);

test("rules fall back to safe values, and the range and days stay within limits", () => {
  assert.deepEqual(waitlistRules({}), { autoPromote: false, claimWindowHours: 24, notify: true, cardHolds: false, holdFirst: 10, holdDays: 3 });
  const odd = waitlistRules({ waitlistRules: { holdFirst: "0", holdDays: 30, claimWindowHours: -1, cardHolds: "yes" } });
  assert.deepEqual([odd.holdFirst, odd.holdDays, odd.claimWindowHours, odd.cardHolds], [1, 7, 0, false]);
});

test("a place can only be given without asking when there's nothing to pay or choose", () => {
  const hours = (e) => waitlistRules({ ...e, waitlistRules: { claimWindowHours: 0 } }).claimWindowHours;
  assert.equal(hours({}), 0);
  assert.equal(hours({ tickets: [{ id: "a", price: 20 }] }), 1);
});

test("only sold-out tickets can be waited for", () => {
  assert.deepEqual(ids(event()), ["a", "c"]);
  assert.deepEqual(ids(event({ sold: 50 })), []);
  const adultsGone = event({ sold: 50, ticketSold: { a: 10 }, tickets: [{ id: "a", name: "Adult", price: 20, qty: 10 }, { id: "c", name: "Child", price: 5, qty: 0 }] });
  assert.deepEqual(ids(adultsGone), ["a"]);
  assert.deepEqual(ids(event({ sold: 50, status: "Sold out" })), ["a", "c"]);
});

test("an event people RSVP to keeps its own waiting list, and isn't on this one", () => {
  assert.deepEqual(ids(event({ tickets: [] })), []);
});

test("a full event with nothing but a donation has a waiting list for its free sign-up", () => {
  const free = event({ tickets: [], donation: { enabled: true } });
  assert.deepEqual(waitlistTickets(free), [{ id: "", name: "Free registration", price: 0, limit: 10, min: 1 }]);
  assert.equal(joinProblem(free, { name: "Ada", email: "ada@example.test", ticketId: "", quantity: 1 }), "");
  assert.deepEqual(ids(event({ tickets: [], donation: { enabled: true }, sold: 50 })), []);
  assert.deepEqual(ids(event({ tickets: [], hasSales: true })), [], "tickets were removed, so nothing is on offer");
});

test("there's no waiting list for drafts, ended or approval events, or when it's switched off", () => {
  for (const extra of [{ status: "Draft" }, { status: "Ended" }, { rsvp: { waitlist: false } }, { rsvp: { requireApproval: true } }, { slots: [{ id: "s", enabled: true }], slotBooking: { enabled: true } }]) {
    assert.deepEqual(ids(event(extra)), [], JSON.stringify(extra));
  }
});

test("numbered seats, booths and tickets behind a code are left out", () => {
  assert.deepEqual(ids(event({ seating: { seatMapId: "m", sectionTiers: { s1: "a" } } })), ["c"]);
  assert.deepEqual(ids(event({ expo: { boothTiers: { b1: "c" } } })), ["a"]);
  assert.deepEqual(ids(event({ ticketRules: { accessCode: true }, accessCodes: [{ id: "x", code: "VIP", ticketIds: ["a"] }] })), ["c"]);
});

test("joining says plainly what's wrong", () => {
  const ask = (input, e = event()) => joinProblem(e, { name: "Ada", email: "ada@example.test", ticketId: "a", quantity: 1, ...input });
  assert.equal(ask({}), "");
  assert.match(ask({ email: "nope" }), /email/i);
  assert.match(ask({ name: " " }), /name/i);
  assert.match(ask({ quantity: 99 }), /up to/i);
  assert.match(ask({ ticketId: "zzz" }), /no waitlist/i);
  assert.match(ask({}, event({ sold: 50 })), /still tickets/i);
});

test("a hold ends after the organiser's days, the provider's limit, or when the event starts", () => {
  const now = new Date("2027-02-01T00:00:00Z");
  const at = (extra, rest = {}) => holdEnds(event({ waitlistRules: { holdDays: 5, ...extra } }), { now, ...rest })?.toISOString();
  assert.equal(at(), "2027-02-06T00:00:00.000Z");
  assert.equal(at({}, { providerDays: 3 }), "2027-02-03T23:00:00.000Z");
  assert.equal(at({}, { heldUntil: "2027-02-04T00:00:00Z" }), "2027-02-03T23:00:00.000Z");
  assert.equal(holdEnds(event({ date: "2027-02-02", time: "10:00" }), { now }).toISOString(), "2027-02-02T10:00:00.000Z");
  assert.equal(holdEnds(event({ date: "2027-01-01" }), { now }), null);
});

test("who may hold a card", () => {
  const e = event({ waitlistRules: { cardHolds: true, holdFirst: 2 } });
  assert.equal(mayHold(e, { state: "waiting", place: 2, ticket_id: "a" }), true);
  assert.equal(mayHold(e, { state: "waiting", place: 3, ticket_id: "a" }), false);
  assert.equal(mayHold(e, { state: "held", place: 1, ticket_id: "a" }), false);
  assert.equal(mayHold(event(), { state: "waiting", place: 1, ticket_id: "a" }), false);
  assert.equal(mayHold({ ...e, tickets: [{ id: "a", price: 0 }] }, { state: "waiting", place: 1, ticket_id: "a" }), false);
});

test("the order is recorded at the price the guest agreed to", () => {
  // buy_ticket takes an early-bird discount off by itself, so the full price is only passed while that still gives the same sum.
  assert.equal(bookingPrice({ price: 20, unit_price: 15 }, { price: 20, unitPrice: 15 }), 20);
  assert.equal(bookingPrice({ price: 20, unit_price: 15 }, { price: 20, unitPrice: 20 }), 15);
  assert.equal(bookingPrice({ price: 20, unit_price: 20 }, null), 20);
});

test("a ticket's own rules hold on the waiting list: how many, and its sales dates", () => {
  const ruled = (rules) => event({ tickets: [{ id: "a", name: "Adult", price: 20, qty: 0, rules }] });
  const ask = (e, quantity) => joinProblem(e, { name: "Ada", email: "ada@x.test", ticketId: "a", quantity });
  assert.match(ask(ruled({ minPerOrder: 2 }), 1), /at least 2 Adult/);
  assert.equal(ask(ruled({ minPerOrder: 2 }), 2), "");
  assert.match(ask(ruled({ maxPerOrder: 3 }), 4), /up to 3/);
  const over = ruled({ sales: { mode: "window", endAt: "2020-01-01" } });
  assert.deepEqual([ids(over), ask(over, 1)], [[], "Sales for Adult have closed."]);
  const entry = { state: "waiting", place: 1, ticket_id: "a", quantity: 1 };
  const holds = { waitlistRules: { cardHolds: true } };
  assert.deepEqual([mayHold({ ...ruled({}), ...holds }, entry), mayHold({ ...over, ...holds }, entry)], [true, false]);
});
