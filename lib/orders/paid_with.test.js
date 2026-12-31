import test from "node:test";
import assert from "node:assert/strict";

import { paidWith } from "./paid_with.js";

const square = {
  channel: "square", provider: "square", capturedAt: "2026-12-31T10:00:00Z", paymentId: "p-1", providerPaymentId: "SQ1",
  amount: 5000, currency: "usd", method: "apple_pay", card: { brand: "american_express", last4: "1111", funding: "credit", checks: { cvc: "pass", postalCode: "pass", line1: "unchecked" } },
};

test("an order says who took the money, and how", () => {
  assert.deepEqual(paidWith({ stripeSessionId: "cs_1", stripePaymentIntentId: "pi_1", stripePaymentDetails: { channel: "connected" } }), {
    provider: "stripe", label: "Stripe", online: true, gateway: null,
  });
  const paid = paidWith({ stripeSessionId: "p-1", stripePaymentIntentId: "SQ1", stripePaymentDetails: square });
  assert.deepEqual([paid.provider, paid.label, paid.online], ["square", "Square", true]);
  assert.deepEqual([paid.gateway.method, paid.gateway.card, paid.gateway.amount, paid.gateway.reference], ["Apple Pay", "American Express •••• 1111", 5000, "SQ1"]);
  assert.deepEqual([paid.gateway.cvc, paid.gateway.postalCode], ["pass", "pass"]);
});

test("PayPal and Venmo have no card", () => {
  const { gateway } = paidWith({ stripeSessionId: "p-2", stripePaymentDetails: { ...square, channel: "paypal", method: "venmo", card: null, currency: "jpy", amount: 900 } });
  assert.deepEqual([gateway.method, gateway.card, gateway.amount], ["Venmo", null, 900]);
});

test("orders without an online payment, or from before details were kept, don't guess", () => {
  assert.deepEqual(paidWith({}), { provider: null, label: "", online: false, gateway: null });
  assert.deepEqual(paidWith(null), { provider: null, label: "", online: false, gateway: null });
  assert.equal(paidWith({ stripeSessionId: "cs_1", stripePaymentDetails: null }).provider, "stripe");
  assert.equal(paidWith({ stripeSessionId: "cs_1", stripePaymentDetails: { channel: "constructor" } }).provider, "stripe");
});
