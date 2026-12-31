import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/pay/server": js("export const pay={gateway:(id)=>({payments:globalThis.__counter.payments(id)})};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const confirm = (await import("../../app/api/checkout/confirm/route.js")).POST;
const resume = (await import("../../app/api/checkout/resume/route.js")).GET;

const ID = "0b6cdb0e-0000-4000-8000-000000000001";
let counter;
beforeEach(() => {
  counter = globalThis.__counter = {
    asked: [],
    payments: (id) => ({
      confirm: async (input) => (counter.asked.push([id, input]), counter.outcome?.()),
      resume: async (paymentId) => (counter.asked.push([id, paymentId]), counter.form),
      get: async () => ({ metadata: { eventId: "e1", waitlistKind: counter.kind } }),
    }),
  };
});
const send = async (body) => {
  const response = await confirm(new Request("https://t.test/x", { method: "POST", body: JSON.stringify({ paymentId: ID, pay: "square", token: "cnon:1", ...body }) }));
  return [response.status, await response.json()];
};
const pickUp = async (query) => {
  const response = await resume(new Request(`https://t.test/x?${new URLSearchParams(query)}`));
  return [response.status, await response.json()];
};

test("what the form returned puts the money on hold, with the buyer's own name", async () => {
  assert.deepEqual(await send({ method: "card", buyer: { name: "  Ada Lovelace ", email: "ada@example.test", admin: true } }), [200, { ok: true }]);
  assert.deepEqual(counter.asked, [["square", { paymentId: ID, token: "cnon:1", method: "card", buyer: { name: "Ada Lovelace", email: "ada@example.test" } }]]);
});

test("a refused card says why and may be tried again", async () => {
  counter.outcome = () => { throw Object.assign(new Error("Your card was declined."), { status: 402, code: "CARD_DECLINED", declined: true }); };
  assert.deepEqual(await send(), [402, { error: { message: "Your card was declined.", declined: true } }]);
});

test("trouble on our side is never called a refusal, and says nothing about its cause", async (t) => {
  t.mock.method(console, "error", () => {});
  counter.outcome = () => { throw new Error("connect ECONNREFUSED 10.0.0.1"); };
  const [status, { error }] = await send();
  assert.equal(status, 502);
  assert.equal(error.declined, false);
  assert.doesNotMatch(error.message, /ECONN/);
});

test("only a Square or PayPal payment of ours can be confirmed", async () => {
  for (const body of [{ pay: "acct_1" }, { pay: "toString" }, { paymentId: "1" }, { token: "" }, { token: { a: 1 } }]) assert.equal((await send(body))[0], 400);
  assert.deepEqual(counter.asked, []);
});

test("a buyer coming back from Cash App or PayPal gets the same payment again, or nothing once it's done", async () => {
  counter.form = { provider: "square", paymentId: ID, hasEmail: true, returnUrl: "https://t.test/e/e1" };
  const [status, { payment }] = await pickUp({ session_id: ID, pay: "square" });
  assert.equal(status, 200);
  assert.deepEqual([payment.sessionId, payment.pay, payment.hasEmail, payment.form], [ID, "square", true, counter.form]);
  counter.form = null;
  assert.deepEqual(await pickUp({ session_id: ID, pay: "square" }), [200, { payment: null }]);
  assert.equal((await pickUp({ session_id: "cs_1", pay: "acct_1" }))[0], 400);
});
