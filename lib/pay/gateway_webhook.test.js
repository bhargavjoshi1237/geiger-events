import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "next/server": js("export const after=()=>{};"),
  "@/lib/checkout/fulfill": js("export const fulfillPayment=async(...a)=>{globalThis.__post.done.push(a);};"),
  "@/lib/notifications/server": js("export const notifyRefundFailed=async(n)=>{globalThis.__post.told.push(n);};"),
  "@/lib/orders/gateway_events": js("export const recordGatewayRefund=async(...a)=>{globalThis.__post.noted.push(a);};export const recordGatewayDispute=recordGatewayRefund;"),
  "@/lib/pay/server": js("export const pay={gateway:(id)=>({label:'Square',webhooks:{handler:(options)=>async(request)=>{globalThis.__post.options=options;return Response.json({id,body:await request.text()});}}})};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { gatewayWebhook } = await import("./gateway_webhook.js");

let post;
beforeEach(async () => {
  post = globalThis.__post = { done: [], told: [], noted: [], options: null };
  const response = await gatewayWebhook("square")(new Request("https://t.test/api/pay/webhook/square", { method: "POST", body: "{}" }));
  assert.deepEqual(await response.json(), { id: "square", body: "{}" });
});

test("a payment on hold is booked and charged even when its buyer closed the page", async () => {
  assert.equal(post.options.url, "https://t.test/api/pay/webhook/square");
  await post.options.onPaymentHeld({ id: "p1" });
  const [name, id, options] = post.done[0];
  assert.deepEqual([name, id, options.source], ["square", "p1", "webhook"]);
});

test("the organiser hears when a bank turns a refund down", async () => {
  const payment = { currency: "usd", metadata: { eventId: "e1", name: "Ada" } };
  await post.options.onRefundFailed(payment, { refund: { id: "r1", amount: 1250 } });
  assert.deepEqual(post.told[0], { eventId: "e1", buyerName: "Ada", refundId: "r1", provider: "Square", amount: "$12.50" });
  await post.options.onRefundFailed(payment, { refund: { id: "r2" } });
  assert.equal(post.told[1].amount, "");
});

test("a refund or dispute made at the provider reaches the order", async () => {
  await post.options.onRefunded({ id: "p1" }, { event: { refund: { id: "r1" } } });
  await post.options.onDisputed({ id: "p1" }, { event: {} });
  assert.deepEqual(post.noted, [[{ id: "p1" }, { refund: { id: "r1" }, provider: "Square" }], [{ id: "p1" }, { provider: "Square" }]]);
});

test("a payment that falls through later takes its tickets back", async () => {
  await post.options.onPaymentReleased({ id: "p1" });
  const [name, id, options] = post.done[0];
  assert.deepEqual([name, id, options.source], ["square", "p1", "webhook"]);
});
