import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/pay/server": js("export const projectPayments=async()=>globalThis.__shop.settings;export const projectOrganization=async()=>'org1';export const pay=globalThis.__shop.pay;"),
  "@/lib/stripe/server": js("export const isDemoConfigured=()=>globalThis.__shop.demo;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});

const service = (id) => ({
  get configured() { return shop.accounts[id] !== undefined; },
  accounts: {
    requireReady: async () => {
      if (typeof shop.accounts[id] === "string") throw Object.assign(new Error(shop.accounts[id]), { code: shop.accounts[id] });
      return shop.accounts[id];
    },
  },
});
const shop = (globalThis.__shop = {});
shop.pay = Object.assign(service("stripe"), { gateway: service });
Object.defineProperty(shop.pay, "configured", { get: () => shop.accounts.stripe !== undefined });
const { checkoutChannel } = await import("./channel.js");

beforeEach(() => {
  shop.demo = true;
  shop.settings = { demoMode: false, cardProvider: "stripe", paypal: false };
  shop.accounts = { stripe: { stripe_account_id: "acct_1" }, square: {}, paypal: {} };
});
const event = { projectId: "p1" };
const stripe = { kind: "connected", organizationId: "org1", stripeAccount: "acct_1" };
const gateway = (provider) => ({ kind: "gateway", organizationId: "org1", provider });

test("a project sells through the card provider it chose", async () => {
  assert.deepEqual(await checkoutChannel(event), { channel: stripe, also: null });
  shop.settings.cardProvider = "square";
  assert.deepEqual(await checkoutChannel(event), { channel: gateway("square"), also: null });
});

test("PayPal sits beside the cards when it's on, and sells alone when there are none", async () => {
  shop.settings.paypal = true;
  assert.deepEqual(await checkoutChannel(event), { channel: stripe, also: gateway("paypal") });
  shop.accounts.stripe = "account_not_connected";
  assert.deepEqual(await checkoutChannel(event), { channel: gateway("paypal"), also: null });
});

test("trouble with PayPal never stops card sales", async (t) => {
  t.mock.method(console, "error", () => {});
  shop.settings.paypal = true;
  shop.accounts.paypal = "account_not_ready";
  assert.deepEqual(await checkoutChannel(event), { channel: stripe, also: null });
  shop.accounts.paypal = "provider_error";
  assert.deepEqual(await checkoutChannel(event), { channel: stripe, also: null });
});

test("nothing ready means no online sales, and an outage is reported as one", async () => {
  shop.accounts = {};
  assert.equal((await checkoutChannel(event)).status, 409);
  shop.accounts = { stripe: "store_error" };
  await assert.rejects(checkoutChannel(event), /store_error/);
});

test("demo mode only ever uses the demo sandbox", async () => {
  shop.settings = { demoMode: true, cardProvider: "square", paypal: true };
  assert.deepEqual(await checkoutChannel(event), { channel: { kind: "demo" }, also: null });
  shop.demo = false;
  assert.equal((await checkoutChannel(event)).status, 503);
});
