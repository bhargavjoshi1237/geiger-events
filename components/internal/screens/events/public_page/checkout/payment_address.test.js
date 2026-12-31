import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";

import { dropPaymentFromAddress, keepPaymentInAddress, paymentInAddress } from "./payment_address.js";

const PAGE = "https://geiger.studio/events/e/e1/packages?ref=x#tickets";
const returnTo = (id) => ({ returnUrl: `https://geiger.studio/events/e/e1?session_id=${id}&pay=acct_1` });

function open(href) {
  const window = { location: new URL(href) };
  window.history = { replaceState: (state, title, next) => { window.location = new URL(next, window.location); } };
  globalThis.window = window;
}
beforeEach(() => open(PAGE));

test("while a payment is being made, a reload goes to the event page that checks it", () => {
  keepPaymentInAddress(returnTo("cs_1"));
  assert.equal(window.location.href, returnTo("cs_1").returnUrl);
  assert.equal(paymentInAddress(), true);
});

test("a settled payment leaves the address as it was", () => {
  keepPaymentInAddress(returnTo("cs_1"));
  dropPaymentFromAddress();
  assert.equal(window.location.href, PAGE);
  assert.equal(paymentInAddress(), false);
});

test("trying again keeps the address the page started with", () => {
  keepPaymentInAddress(returnTo("cs_1"));
  keepPaymentInAddress(returnTo("cs_2"));
  assert.equal(window.location.href, returnTo("cs_2").returnUrl);
  dropPaymentFromAddress();
  assert.equal(window.location.href, PAGE);
});

test("dropping a payment that was never kept changes nothing", () => {
  dropPaymentFromAddress();
  assert.equal(window.location.href, PAGE);
});

test("a page opened by coming back from a provider keeps everything but the payment", () => {
  open("https://geiger.studio/events/e/e1/waitlist?t=abc&session_id=p1&pay=paypal&token=O1&PayerID=B1");
  dropPaymentFromAddress();
  assert.equal(window.location.href, "https://geiger.studio/events/e/e1/waitlist?t=abc");
});
