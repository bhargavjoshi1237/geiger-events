import test from "node:test";
import assert from "node:assert/strict";

import { routingView, sellingWith } from "./routing_view.js";

const active = { status: "active", id: "a" };
const none = { status: "not_connected" };
const settings = (over = {}) => ({
  demoMode: false, canManage: true, cardProvider: "stripe", paypal: false, account: active,
  gateways: { square: { configured: true, account: none }, paypal: { configured: true, account: none } },
  ...over,
});
const gateways = (square, paypal) => ({ square: { configured: true, account: square }, paypal: { configured: true, account: paypal } });

test("who takes the money is the chosen card provider, and PayPal when it's on and ready", () => {
  assert.deepEqual(sellingWith(settings()), { cards: "Stripe", paypal: false });
  assert.deepEqual(sellingWith(settings({ cardProvider: "square" })), { cards: null, paypal: false }, "an account that isn't chosen doesn't count");
  assert.deepEqual(sellingWith(settings({ cardProvider: "square", paypal: true, gateways: gateways(active, active) })), { cards: "Square", paypal: true });
  assert.deepEqual(sellingWith(settings({ paypal: true })), { cards: "Stripe", paypal: false });
  assert.deepEqual(sellingWith({ account: active }), { cards: "Stripe", paypal: false }, "answers from before there were providers");
});

test("the page says where sales go", () => {
  assert.match(routingView(settings()).title, /go to your Stripe account/);
  assert.match(routingView(settings({ paypal: true, gateways: gateways(none, active) })).title, /Stripe and PayPal accounts/);
  assert.match(routingView(settings({ account: none, paypal: true, gateways: gateways(none, active) })).title, /PayPal account/);
  assert.match(routingView(settings({ demoMode: true })).title, /Demo mode/);
});

test("paused sales name the account that's holding them up, and who can fix it", () => {
  const square = (account, over = {}) => routingView(settings({ cardProvider: "square", gateways: gateways(account, none), ...over }));
  assert.equal(square(none).tone, "warning");
  assert.match(square(none).note, /Connect Square/);
  assert.match(square({ status: "action_required", notice: "Turn on card payments in Square." }).note, /Turn on card payments in Square\./);
  assert.match(square({ status: "pending" }).note, /Square is reviewing/);
  assert.equal(square({ status: "rejected" }).tone, "danger");
  assert.match(square(none, { canManage: false }).note, /organization owner/);
});
