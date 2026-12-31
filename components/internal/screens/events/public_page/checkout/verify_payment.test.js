import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";

import { afterFailure } from "./verify_payment.js";

const card = { sessionId: "cs_1", pay: "acct_1" };
const paypal = { sessionId: "p1", pay: "paypal", provider: "paypal" };
const unpaid = { ok: false, paid: false };
let asked;
let answer;
beforeEach(() => {
  asked = [];
  answer = unpaid;
  globalThis.fetch = async (url) => (asked.push(Object.fromEntries(new URL(url, "https://t.test").searchParams)), Response.json(answer));
});

test("a declined card needs no question, and its form can be used again", async () => {
  assert.equal(await afterFailure(card, { declined: true, instead: paypal }), null);
  assert.deepEqual(asked, []);
});

test("after a lost connection a Stripe form stays open when nothing was paid", async () => {
  assert.equal(await afterFailure(card, { declined: false, instead: paypal }), null);
  assert.deepEqual(asked, [{ session_id: "cs_1", pay: "acct_1", keep: "1", instead: "paypal:p1" }]);
  answer = { ok: true, orderId: "o1" };
  assert.deepEqual(await afterFailure(card, { declined: false }), answer);
});

test("a PayPal payment that may still arrive is closed before the buyer can pay another way", async () => {
  assert.deepEqual(await afterFailure(paypal, { declined: false, instead: card }), unpaid);
  assert.deepEqual(asked, [{ session_id: "p1", pay: "paypal", instead: "acct_1:cs_1" }]);
});
