import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";

import { returningPayment, submitPayment } from "./gateway_payment.js";

let calls;
let answer;
beforeEach(() => {
  calls = [];
  answer = {};
  globalThis.fetch = async (url, init) => {
    calls.push([String(url), init?.body ? JSON.parse(init.body) : null]);
    if (answer instanceof Error) throw answer;
    return { json: async () => answer };
  };
});
const back = (query) => new URLSearchParams(query);

test("what the form returned goes to the server with the payment it belongs to", async () => {
  answer = { ok: true };
  assert.deepEqual(await submitPayment({ sessionId: "p1", pay: "square" }, { token: "cnon", method: "card", buyer: { name: "Ada" } }), { ok: true });
  assert.deepEqual(calls[0][1], { paymentId: "p1", pay: "square", token: "cnon", method: "card", buyer: { name: "Ada" } });
  answer = new Error("offline");
  await assert.rejects(submitPayment({ sessionId: "p1", pay: "square" }, {}), "the form decides what a lost answer means");
});

test("a buyer coming back from Cash App gets the same payment again", async () => {
  answer = { payment: { sessionId: "p1", pay: "square" } };
  assert.deepEqual(await returningPayment(back("session_id=p1&pay=square")), answer.payment);
  answer = { payment: null };
  assert.equal(await returningPayment(back("session_id=p1&pay=square")), null);
  answer = new Error("offline");
  assert.equal(await returningPayment(back("session_id=p1&pay=square")), null);
});

test("Stripe's payments are never asked for again", async () => {
  assert.equal(await returningPayment(back("session_id=cs_1&pay=acct_1")), null);
  assert.equal(calls.length, 0);
});

test("a buyer who approved on PayPal's own page doesn't have to approve twice", async () => {
  answer = { ok: true };
  assert.equal(await returningPayment(back("session_id=p1&pay=paypal&token=ORDER1&PayerID=B1")), null);
  assert.deepEqual(calls.map(([, body]) => body), [{ paymentId: "p1", pay: "paypal", token: "ORDER1" }]);
  // Cancelled there: PayPal sends the order back without a payer.
  answer = { payment: { sessionId: "p1", pay: "paypal" } };
  assert.deepEqual(await returningPayment(back("session_id=p1&pay=paypal&token=ORDER1")), answer.payment);
});
