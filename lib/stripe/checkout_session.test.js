import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "next/server": js("export const after=(fn)=>{globalThis.__pay.later.push(fn);};"),
  "@/lib/stripe/branding": js("export const checkoutBranding=()=>({button_color:'#111111'});"),
  "@/lib/stripe/server": js("export const publishableKey=()=>globalThis.__pay.key;export const getDemoStripe=()=>globalThis.__pay.stripe;"),
  "@/lib/pay/card_rules": js("export const cardRulesFor=async()=>{if(globalThis.__pay.rules instanceof Error)throw globalThis.__pay.rules;return globalThis.__pay.rules;};"),
  "@/lib/pay/server": js("export const channelParam=(c)=>c.stripeAccount||'demo';export const pay={checkout:{create:async(i)=>{globalThis.__pay.sent=i;return globalThis.__pay.answer(i);}},domains:{ensure:async(...a)=>{globalThis.__pay.domain=a;}}};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { startStripeCheckout: startCheckout } = await import("./checkout_session.js");
const { normalizeCardRules } = await import("@geiger/pay");

let state;
beforeEach(() => {
  state = globalThis.__pay = {
    later: [],
    key: "pk_test_1",
    rules: normalizeCardRules({}),
    answer: (i) => ({ sessionId: "cs_1", ...(i.uiMode ? { clientSecret: "secret", url: null } : { url: "https://stripe.test", clientSecret: null }) }),
    stripe: {
      coupons: { create: async () => ({ id: "c1" }) },
      checkout: { sessions: { create: async (s) => { state.sent = s; return { id: "cs_1", ...(s.ui_mode ? { client_secret: "secret" } : { url: "https://stripe.test" }) }; } } },
    },
  };
});

const HOSTED = { url: "https://stripe.test", sessionId: "cs_1", pay: "acct_1" };
const connected = { kind: "connected", organizationId: "org1", stripeAccount: "acct_1" };
const start = (over = {}) =>
  startCheckout({
    channel: connected,
    event: { id: "e1", projectId: "p1", name: "Gala" },
    items: [{ name: "Adult", amount: 1000, quantity: 2 }],
    discount: null,
    currency: "cad",
    email: "ada@example.test",
    metadata: { eventId: "e1" },
    returnUrl: "https://tickets.test/events/e/e1?ref=ig#tickets",
    inPage: true,
    ...over,
  });

test("the page gets what its payment form needs, and no address of Stripe's own page", async () => {
  assert.deepEqual(await start(), {
    payment: {
      clientSecret: "secret", publishableKey: "pk_test_1", stripeAccount: "acct_1", sessionId: "cs_1", pay: "acct_1", hasEmail: true, billingAddress: false,
      returnUrl: "https://tickets.test/events/e/e1?ref=ig&session_id={CHECKOUT_SESSION_ID}&pay=acct_1".replace("{CHECKOUT_SESSION_ID}", "cs_1"),
    },
  });
  assert.equal(state.sent.uiMode, "elements");
  assert.equal(state.sent.returnUrl, "https://tickets.test/events/e/e1?ref=ig&session_id={CHECKOUT_SESSION_ID}&pay=acct_1");
  assert.deepEqual([state.sent.successUrl, state.sent.sessionParams.branding_settings], [undefined, undefined]);
  await state.later[0]();
  assert.deepEqual(state.domain, ["org1", "tickets.test"]);
});

test("without a key, or when the page asks for it, the buyer goes to Stripe's page", async () => {
  assert.deepEqual(await start({ inPage: false }), HOSTED);
  state.key = "";
  assert.deepEqual(await start(), HOSTED);
  assert.match(state.sent.successUrl, /session_id=\{CHECKOUT_SESSION_ID\}&pay=acct_1$/);
  assert.equal(state.sent.cancelUrl, "https://tickets.test/events/e/e1?ref=ig&canceled=1");
  assert.deepEqual(state.sent.sessionParams.branding_settings, { button_color: "#111111" });
  assert.equal(state.later.length, 0);
});

test("branding Stripe refuses never stops a sale", async () => {
  let calls = 0;
  state.answer = () => { if (++calls === 1) throw new Error("bad branding"); return { sessionId: "cs_1", url: "https://stripe.test" }; };
  assert.deepEqual(await start({ inPage: false }), HOSTED);
  assert.equal(state.sent.sessionParams.branding_settings, undefined);
});

test("the name is asked for on Stripe's page only, as the form in the page asks itself", async () => {
  await start({ inPage: false, askName: true });
  assert.deepEqual(state.sent.sessionParams.name_collection, { individual: { enabled: true, optional: false } });
  const { payment } = await start({ askName: true, email: "" });
  assert.deepEqual([state.sent.sessionParams.name_collection, payment.hasEmail], [undefined, false]);
});

test("a real sale carries the card rules, and so does a demo one", async () => {
  state.rules = normalizeCardRules({ threeDSecure: "any", checks: { line1: "fail" } });
  const { payment } = await start();
  assert.equal(payment.billingAddress, true);
  assert.deepEqual([state.sent.cardRules, state.sent.instantOnly], [state.rules, true]);

  await start({ channel: { kind: "demo" }, discount: { amountOff: 100, name: "Code TEN" }, expiresAt: 1_800_000_000_000 });
  assert.deepEqual(state.sent.payment_method_options, { card: { capture_method: "manual", request_three_d_secure: "any" } });
  assert.deepEqual([state.sent.ui_mode, state.sent.billing_address_collection, state.sent.expires_at], ["elements", "required", 1_800_000_000]);
  assert.equal(state.sent.metadata.geiger_checks, "line1:fail,postalCode:off,cvc:off");
  assert.ok(state.sent.excluded_payment_method_types.includes("us_bank_account"));
  assert.deepEqual(state.sent.discounts, [{ coupon: "c1" }]);
  assert.deepEqual([state.sent.success_url, state.sent.cancel_url], [undefined, undefined]);
});

test("rules that can't be read stop the sale instead of being skipped", async () => {
  state.rules = new Error("database busy");
  await assert.rejects(start(), /database busy/);
  assert.equal(state.sent, undefined);
});

test("a hold for the waiting list takes cards only and is never charged on the spot", async () => {
  await start({ holdOnly: true });
  assert.equal(state.sent.holdOnly, true);
  await start({ holdOnly: true, channel: { kind: "demo" } });
  assert.deepEqual([state.sent.payment_method_types, state.sent.payment_method_options.card.capture_method, state.sent.excluded_payment_method_types], [["card"], "manual", undefined]);
  assert.ok(state.sent.metadata.geiger_checks || Object.values(state.sent.metadata).some((v) => /cvc/.test(v)));
});

test("a payment plan keeps the card for the later payments, in the page and on Stripe's page", async () => {
  for (const inPage of [true, false]) {
    await start({ inPage, keepCard: true });
    const { sessionParams, instantOnly } = state.sent;
    assert.deepEqual([sessionParams.payment_method_types, sessionParams.customer_creation, sessionParams.payment_intent_data.setup_future_usage], [["card"], "always", "off_session"]);
    assert.equal(instantOnly, false, "Stripe refuses a list of allowed methods beside a list of excluded ones");
  }
  await start({ keepCard: true, channel: { kind: "demo" }, descriptor: "GALA" });
  assert.equal(state.sent.payment_intent_data.setup_future_usage, "off_session");
  assert.equal("excluded_payment_method_types" in state.sent, false);
  await start();
  assert.equal(state.sent.sessionParams?.payment_intent_data, undefined);
});
