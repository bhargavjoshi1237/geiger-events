import assert from "node:assert/strict";
import test from "node:test";
import * as sponsorship from "./sponsorship.js";

test("an empty sponsor marquee has no items; populated tracks repeat with unique keys", () => {
  assert.deepEqual(sponsorship.marqueeSponsors([]), []);
  const items = sponsorship.marqueeSponsors([{ id: "one", name: "Sponsor" }]);
  assert.equal(items.length, 8);
  assert.equal(new Set(items.map((item) => item.id)).size, 8);
  assert.ok(items.every((item) => item.name === "Sponsor"));
});

test("reserved slots remain unavailable even when pending sponsors are private", () => {
  const spot = sponsorship.normalizeSpot({
    id: "spot", quantity: 3, reserved: 2,
    fills: [{ id: "fill", status: "confirmed" }],
  });
  assert.deepEqual(sponsorship.spotCounts(spot), { filled: 2, confirmed: 1, left: 1 });
});

test("selling online is off until someone clearly switches it on", () => {
  assert.equal(sponsorship.EMPTY_SPONSORSHIP_PAGE.sellOnline, false);
  for (const value of [undefined, {}, { enabled: true }, { sellOnline: "true" }, { sellOnline: 1 }]) assert.equal(sponsorship.normalizeSponsorshipPage(value).sellOnline, false);
  assert.equal(sponsorship.normalizeSponsorshipPage({ sellOnline: true }).sellOnline, true);
});

test("a spot can be bought only when it's open, has a price and the page shows it", () => {
  const page = sponsorship.normalizeSponsorshipPage({ enabled: true, sellOnline: true });
  const spot = sponsorship.normalizeSpot({ id: "gold", price: 1500 });
  assert.equal(sponsorship.isBuyable(page, spot), true);
  assert.equal(sponsorship.isBuyable({ ...page, sellOnline: false }, spot), false);
  assert.equal(sponsorship.isBuyable({ ...page, showPrices: false }, spot), false);
  assert.equal(sponsorship.isBuyable({ ...page, enabled: false }, spot), false);
  assert.equal(sponsorship.isBuyable(page, { ...spot, open: false }), false);
  assert.equal(sponsorship.isBuyable(page, sponsorship.normalizeSpot({ id: "free", price: 0 })), false);
});

test("a sponsor who paid online keeps their order; others have none", () => {
  const { fills } = sponsorship.normalizeSpot({ id: "gold", quantity: 2, fills: [{ id: "a", orderId: "o1" }, { id: "b" }] });
  assert.equal(fills[0].orderId, "o1");
  assert.equal("orderId" in fills[1], false);
});

test("a price is shown as it will be charged", () => {
  assert.doesNotMatch(sponsorship.formatSpotPrice({ price: 1500 }, "USD"), /[.,]00$/);
  assert.match(sponsorship.formatSpotPrice({ price: 99.5 }, "USD"), /99[.,]50/);
  assert.equal(sponsorship.formatSpotPrice({ price: null }, "USD"), "On request");
});
