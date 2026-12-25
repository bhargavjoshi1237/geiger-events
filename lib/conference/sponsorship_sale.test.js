import assert from "node:assert/strict";
import test from "node:test";

import { HOLD_REFUSALS, PAY_MINUTES, buyerInput } from "./sponsorship_sale.js";

const values = { company: "  Acme   Ltd ", contactName: "Ada", email: "ADA@acme.test", website: "acme.test" };
const on = (page = {}) => ({ sponsorshipPage: { enabled: true, sellOnline: true, ...page } });

test("nothing is sold until the team has switched it on", () => {
  for (const meta of [undefined, {}, { sponsorshipPage: { enabled: true } }, { sponsorshipPage: { enabled: true, sellOnline: "yes" } }, on({ enabled: false })]) {
    assert.deepEqual(buyerInput({ values }, meta), { error: HOLD_REFUSALS.closed, closed: true });
  }
});

test("the buyer is tidied up, and nothing else in the request gets through", () => {
  const { buyer } = buyerInput({ values: { ...values, amount: 1 }, price: 1, amount: 1, currency: "jpy", replaces: "abc" }, on());
  assert.deepEqual(buyer, { company: "Acme Ltd", contactName: "Ada", email: "ada@acme.test", website: "https://acme.test", replaces: "abc" });
});

test("company, name and a real address are needed; the website isn't, but it has to be one", () => {
  for (const key of ["company", "contactName", "email"]) assert.match(buyerInput({ values: { ...values, [key]: " " } }, on()).error, /is required/);
  assert.ok(buyerInput({ values: { ...values, email: "ada at acme" } }, on()).error);
  assert.equal(buyerInput({ values: { ...values, website: "" } }, on()).buyer.website, "");
  assert.match(buyerInput({ values: { ...values, website: "javascript:alert(1)" } }, on()).error, /full address/);
  assert.ok(buyerInput({}, on()).error);
  assert.ok(buyerInput(null, on()).error);
});

test("terms the team wrote have to be agreed to", () => {
  const meta = on({ consent: "I agree to the terms" });
  assert.match(buyerInput({ values }, meta).error, /tick the box/);
  assert.match(buyerInput({ values, consent: "true" }, meta).error, /tick the box/);
  assert.ok(buyerInput({ values, consent: true }, meta).buyer);
});

test("Stripe's page closes after its own minimum and before the hold runs out", () => {
  assert.ok(PAY_MINUTES > 30 && PAY_MINUTES < 35);
});
