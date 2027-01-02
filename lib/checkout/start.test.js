import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/pay/card_rules": js("export const cardRulesFor=async()=>globalThis.__till.rules;"),
  "@/lib/pay/server": js("export const pay={gateway:(id)=>({payments:{open:async(i)=>globalThis.__till.open(id,i),annotate:async(...a)=>globalThis.__till.annotate(id,...a)}})};"),
  "@/lib/stripe/checkout_session": js("export const startStripeCheckout=async(o)=>{globalThis.__till.stripe=o;return globalThis.__till.answer;};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { startCheckout } = await import("./start.js");

let till;
beforeEach(() => {
  till = globalThis.__till = {
    opened: [],
    notes: [],
    annotate: (...a) => till.notes.push(a),
    rules: { checks: { cvc: "fail", line1: "off" } },
    answer: { payment: { clientSecret: "s", sessionId: "cs_1", pay: "acct_1", hasEmail: true } },
    open: (id, input) => {
      if (till.refuses?.includes(id)) throw Object.assign(new Error("Main hall takes CAD on Square"), { code: "not_supported" });
      till.opened.push([id, input]);
      return { paymentId: `${id}-1`, form: { provider: id, paymentId: `${id}-1`, hasEmail: true, returnUrl: input.returnUrl.replace("{PAYMENT_ID}", `${id}-1`) } };
    },
  };
});
const gateway = (provider) => ({ kind: "gateway", organizationId: "org1", provider });
const stripe = { kind: "connected", organizationId: "org1", stripeAccount: "acct_1" };
const start = (over = {}) =>
  startCheckout({
    channel: gateway("square"),
    also: null,
    event: { id: "e1", projectId: "p1", name: "Gala", payments: { currency: "cad" } },
    items: [{ name: "Adult · Gala", amount: 1000, quantity: 2 }, { name: "Donation", amount: 500, quantity: 1 }],
    discount: { amountOff: 300, name: "Code" },
    currency: "cad",
    email: "ada@example.test",
    descriptor: "GALA",
    metadata: { eventId: "e1" },
    returnUrl: "https://tickets.test/events/e/e1?ref=ig#tickets",
    inPage: true,
    ...over,
  });

test("a Square sale charges what the order adds up to and comes back to the event page", async () => {
  const { payment } = await start();
  const [, sent] = till.opened[0];
  assert.deepEqual(
    [sent.organizationId, sent.projectId, sent.reference, sent.amount, sent.currency, sent.email, sent.statement, sent.description, sent.metadata, sent.holdMs],
    ["org1", "p1", "e1", 2200, "cad", "ada@example.test", "GALA", "Adult · Gala", { eventId: "e1" }, undefined],
  );
  assert.deepEqual(sent.rules, till.rules);
  assert.deepEqual([payment.provider, payment.sessionId, payment.pay, payment.hasEmail], ["square", "square-1", "square", true]);
  assert.equal(payment.returnUrl, "https://tickets.test/events/e/e1?ref=ig&session_id=square-1&pay=square");
  assert.equal(payment.form.paymentId, "square-1");
});

test("PayPal opens beside the card form for the same order", async () => {
  const { payment, paypal } = await start({ channel: stripe, also: gateway("paypal") });
  assert.equal(payment.sessionId, "cs_1");
  assert.equal("also" in till.stripe, false);
  assert.deepEqual([paypal.pay, paypal.sessionId], ["paypal", "paypal-1"]);
  assert.equal(till.opened[0][1].amount, 2200);
});

test("a page that asked for Stripe's own page doesn't get PayPal as well", async () => {
  till.answer = { url: "https://stripe.test", sessionId: "cs_1", pay: "acct_1" };
  assert.deepEqual(await start({ channel: stripe, also: gateway("paypal"), inPage: false }), till.answer);
  assert.equal(till.opened.length, 0);
});

test("the card form still opens when PayPal can't take this sale", async (t) => {
  t.mock.method(console, "error", () => {});
  till.refuses = ["paypal"];
  assert.deepEqual(await start({ channel: stripe, also: gateway("paypal") }), till.answer);
});

test("a sale the organiser's account can't take is a setup problem, never shown to the buyer in the provider's words", async (t) => {
  t.mock.method(console, "error", () => {});
  till.refuses = ["square"];
  await assert.rejects(start(), (e) => e.status === 409 && !/Square/.test(e.publicMessage) && /organiser/.test(e.publicMessage));
  till.refuses = ["square"];
  await assert.rejects(start({ currency: "eur" }), (e) => e.status === 409 && /can't be paid in EUR/.test(e.publicMessage));
  till.refuses = ["square"];
  assert.equal((await start({ also: gateway("paypal") })).payment.pay, "paypal", "PayPal takes it alone");
});

test("a waiting list hold lasts as long as the provider allows", async () => {
  await start({ holdOnly: true });
  await start({ holdOnly: true, channel: gateway("paypal") });
  assert.deepEqual(till.opened.map(([, i]) => i.holdMs / 864e5), [7, 3]);
});

test("a street address rule made for Stripe doesn't stop sales through Square, which never checks it", async () => {
  till.rules = { checks: { cvc: "strict", line1: "strict" } };
  await start();
  assert.deepEqual(till.opened[0][1].rules, { checks: { cvc: "strict", line1: "off" } });
});

test("PayPal knows which card payment it stands beside, and isn't offered when that can't be saved", async (t) => {
  await start({ channel: stripe, also: gateway("paypal") });
  assert.deepEqual(till.notes, [["paypal", "paypal-1", { beside: "acct_1:cs_1" }]]);
  t.mock.method(console, "error", () => {});
  till.annotate = () => { throw new Error("timeout"); };
  const { payment, paypal } = await start({ channel: stripe, also: gateway("paypal") });
  assert.deepEqual([payment.sessionId, paypal], ["cs_1", undefined]);
});

test("a sale stops being payable when its seats would go back on sale", async () => {
  const expiresAt = Date.now() + 31 * 60_000;
  await start({ expiresAt });
  await start();
  assert.deepEqual(till.opened.map(([, input]) => input.expiresAt), [expiresAt, undefined]);
});
