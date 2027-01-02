import assert from "node:assert/strict";
import test from "node:test";

import { normalizeAccess } from "./access.js";
import { activePurchase, keptOf, priceOf, purchaseState, saleView, untilText } from "./room_sales.js";
import { itemState, needOf, saleOf } from "./rooms.js";

const NOW = Date.parse("2027-03-01T12:00:00Z");
const film = (access, extra = {}) => ({ id: "r1", module: "recording", status: "Published", config: { videoUrl: "https://youtu.be/x", access, ...extra } });
const buy = { enabled: true, price: 12 };
const rent = { enabled: true, price: 4, days: 3 };
const sale = (item) => saleOf(item, itemState(item, NOW), NOW);

test("a price only counts where the organizer sells", () => {
  assert.deepEqual(sale(film({ free: false, purchase: buy, rental: rent })), { buy: 12, rent: 4, days: 3 });
  // Settings saved before selling existed: switching back to free left the old price behind.
  assert.equal(sale(film({ free: true, purchase: buy })), null);
  assert.equal(normalizeAccess({ free: true, purchase: buy }).purchase.price, 12);
  assert.deepEqual(sale(film({ free: true, sellToOthers: true, purchase: buy })), { buy: 12, rent: 0, days: 3 });
  assert.equal(sale(film({ free: true, everyone: true, sellToOthers: true, purchase: buy })), null);
  assert.equal(sale(film({ free: false, purchase: { enabled: true, price: 0 } })), null);
  assert.equal(sale(film({ free: false, purchase: { enabled: true, price: -5 } })), null);
  assert.equal(sale(film({ free: false, purchase: buy }, { public: true })), null);
  assert.equal(sale({ ...film({ free: false, purchase: buy }), status: "Draft" }), null);
  assert.equal(sale({ ...film({ free: false, purchase: buy }), module: "breakout", status: "Open", config: { joinUrl: "https://zoom.us/j/1", access: { free: false, purchase: buy } } }), null);
});

test("a webinar another site lets people into isn't sold here", () => {
  const webinar = (config) => ({ id: "w", module: "webinar", status: "Scheduled", starts_at: "2027-03-02T12:00:00Z", config: { access: { free: false, purchase: buy }, ...config } });
  assert.equal(sale(webinar({ registrationUrl: "https://example.test" })), null);
  assert.equal(sale(webinar({ registrationUrl: "https://example.test", joinUrl: "https://zoom.us/j/1" })).buy, 12);
  assert.equal(sale(webinar({})).buy, 12);
});

test("days can't be sold before there is a day to count from", () => {
  const room = (starts_at) => ({ id: "r", module: "room", status: "Offline", starts_at, config: { watchUrl: "https://youtu.be/x", access: { free: false, purchase: buy, rental: rent } } });
  assert.deepEqual(sale(room("2027-03-02T12:00:00Z")), { buy: 12, rent: 4, days: 3 });
  assert.equal(saleOf(room(null), { state: "Scheduled", open: false }, NOW).rent, 0);
});

test("who gets in, who is offered the price and who isn't", () => {
  const visitor = { signedIn: true, guest: false, member: false, bought: false, sold: true, registered: false };
  const paid = film({ free: false, membership: { enabled: true, planIds: ["p"] }, purchase: buy });
  assert.equal(needOf(paid, visitor), "buy");
  assert.equal(needOf(paid, { ...visitor, signedIn: false }), "buy");
  assert.equal(needOf(paid, { ...visitor, guest: true }), "buy");
  assert.equal(needOf(paid, { ...visitor, bought: true }), "");
  assert.equal(needOf(paid, { ...visitor, member: true }), "");
  assert.equal(needOf(paid, { ...visitor, staff: true }), "");
  assert.equal(needOf(paid, { ...visitor, sold: false }), "members");
  const both = film({ free: true, sellToOthers: true, purchase: buy });
  assert.equal(needOf(both, { ...visitor, guest: true }), "");
  assert.equal(needOf(both, { ...visitor, member: true }), "");
  assert.equal(needOf(both, visitor), "buy");
  const webinar = { id: "w", module: "webinar", config: { access: { free: false, purchase: buy } } };
  assert.equal(needOf(webinar, visitor), "buy");
  assert.equal(needOf(webinar, { ...visitor, bought: true }), "register");
  assert.equal(needOf(webinar, { ...visitor, bought: true, registered: true }), "");
});

test("a purchase opens its own room, and a rental stops by itself", () => {
  const rental = { record_id: "r1", kind: "rent", status: "paid", expires_at: "2027-03-01T13:00:00Z" };
  assert.equal(activePurchase([rental], "r1", NOW), rental);
  assert.equal(activePurchase([rental], "r2", NOW), null);
  assert.equal(activePurchase([rental], "r1", NOW + 3_600_000), null);
  assert.equal(activePurchase([{ ...rental, expires_at: null }], "r1", NOW), null);
  for (const status of ["open", "refunded", "returned"]) assert.equal(activePurchase([{ record_id: "r1", kind: "buy", status }], "r1", NOW), null);
  const longer = { ...rental, expires_at: "2027-03-05T13:00:00Z" };
  const forGood = { record_id: "r1", kind: "buy", status: "paid", expires_at: null };
  assert.equal(activePurchase([rental, longer], "r1", NOW), longer);
  assert.equal(activePurchase([longer, forGood], "r1", NOW), forGood);
});

test("the price a guest sees is the price with tax, in the event's currency", () => {
  const vat = (inclusive) => ({ inclusive, rates: [{ id: "v", name: "VAT", percent: 20, tickets: true }] });
  const view = saleView({ buy: 12, rent: 0, days: 3 }, { currency: "eur", tax: null });
  assert.deepEqual(view, { buy: { amount: 1200, price: "€12.00", tax: "" }, rent: null });
  assert.equal(priceOf(500, { currency: "jpy", tax: null }).total, 500);
  const onTop = priceOf(10, { currency: "usd", tax: vat(false) });
  assert.deepEqual([onTop.price, onTop.total, onTop.tax, onTop.lines[0].amount], [1000, 1200, 200, 200]);
  const inside = priceOf(10, { currency: "usd", tax: vat(true) });
  assert.deepEqual([inside.total, inside.tax, inside.lines], [1000, 167, []]);
});

test("how a purchase reads for the team, and what is left of it", () => {
  const p = { status: "paid", kind: "rent", expires_at: "2027-03-02T00:00:00Z", refunded_minor: 0, amount_minor: 400, currency: "usd" };
  assert.equal(purchaseState(p, NOW), "Open");
  assert.equal(purchaseState({ ...p, refunded_minor: 100 }, NOW), "Partly refunded");
  assert.equal(purchaseState(p, NOW + 86_400_000), "Rental over");
  assert.equal(purchaseState({ ...p, status: "refunded" }, NOW), "Refunded");
  assert.equal(keptOf({ ...p, refunded_minor: 100 }), 3);
  assert.equal(keptOf({ ...p, status: "refunded" }), 0);
  assert.equal(untilText("nonsense"), "");
});
