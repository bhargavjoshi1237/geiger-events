import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/checkout/payments": js("export const loadPayment=async(...a)=>{globalThis.__f.asked=a;return globalThis.__f.loaded;};"),
  "@/lib/checkout/complete": js("export const completeOrder=async(p,o)=>['order',p.key,o.source];"),
  "@/lib/waitlist/serve": js("export const settleWaitlistPayment=async(p,o)=>['waitlist',p.key,o.name,o.source];"),
};
registerHooks({
  resolve: (specifier, context, next) => (Object.hasOwn(mocks, specifier) ? { url: mocks[specifier], shortCircuit: true } : next(specifier, context)),
});
const { fulfillPayment } = await import("./fulfill.js");

test("ticket orders are booked, waiting list payments go to the list, and problems are passed on", async () => {
  const f = (globalThis.__f = { loaded: { payment: { key: "k", meta: { eventId: "e1" } } } });
  assert.deepEqual(await fulfillPayment("acct_1", "cs_1", { closeUnpaid: true }), ["order", "k", "return"]);
  assert.deepEqual(f.asked, ["acct_1", "cs_1", { closeUnpaid: true }]);
  f.loaded.payment.meta.waitlistEntry = "w1";
  assert.deepEqual(await fulfillPayment("square", "p1", { source: "webhook" }), ["waitlist", "k", "square", "webhook"]);
  f.loaded = { problem: { ok: false } };
  assert.deepEqual(await fulfillPayment("demo", "cs_1"), { ok: false });
});
