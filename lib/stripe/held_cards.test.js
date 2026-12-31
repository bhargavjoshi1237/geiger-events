import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

import { createPay } from "@geiger/pay/server";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const stub = (...names) => js(names.map((n) => `export const ${n}=()=>null;`).join(""));
const mocks = {
  "@/components/internal/screens/events/sample_data": js("export const formatDate=(d)=>d;"),
  "@/lib/email/notifications": js("export const sendNotificationEmail=async(m)=>{globalThis.__sale.emails.push(m.to);return {ok:true};};"),
  "@/lib/notifications/server": js("export const notifyPaymentUnfulfilled=async()=>{globalThis.__sale.alerts++;};export const notifyRegistrationPending=()=>null;export const notifyTicketSold=()=>null;"),
  "@/lib/events/registration_answers": stub("splitRegistrationAnswers"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__sale.db;"),
  "@/lib/supabase/events": js("export const getEvent=async()=>({id:'e1',projectId:'p1',name:'Gala'});"),
  "@/lib/supabase/order_seats": js("export const seatsForOrders=async()=>new Map();"),
  "@/lib/supabase/orders": js("export const buyTicket=async()=>globalThis.__sale.buy();"),
  "@/lib/supabase/registrations": stub("registerForEvent"),
  "@/lib/supabase/ticket_questions": stub("linkTicketAnswers"),
  "@/lib/pay/server": js("export const confirmChannel=async()=>true;export const stripeForChannel=()=>({stripe:globalThis.__sale.stripe,options:undefined});export const pay={holds:{isHeld:(s)=>globalThis.__sale.pay.holds.isHeld(s),settle:(a)=>globalThis.__sale.pay.holds.settle(a)}};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { fulfillCheckoutSession } = await import("./fulfill-checkout.js");

const final = (code) => Object.assign(new Error(code), { type: "StripeInvalidRequestError", code });

// One held card, one order table and one mailbox.
let sale;
beforeEach(() => {
  const intent = {
    id: "pi_1",
    status: "requires_capture",
    metadata: {},
    latest_charge: {
      payment_method_details: {
        type: "card",
        card: { wallet: null, checks: { address_line1_check: "pass", address_postal_code_check: "pass", cvc_check: "pass" } },
      },
    },
  };
  sale = {
    intent,
    order: null,
    emails: [],
    alerts: 0,
    captureError: null,
    session: () => ({
      id: "cs_1",
      status: "complete",
      payment_status: intent.status === "succeeded" ? "paid" : "unpaid",
      payment_intent: "pi_1",
      currency: "usd",
      amount_total: 2000,
      return_url: "https://x.test/events/e/e1?session_id=cs_1",
      metadata: { eventId: "e1", name: "Ada", email: "ada@example.test", ticketName: "Adult", price: "10", quantity: "2", skipReg: "1", geiger_checks: "line1:fail,postalCode:fail,cvc:fail" },
    }),
    buy: () => {
      sale.order = { id: "o1", stripe_session_id: "cs_1", metadata: {} };
      return { ok: true, orderId: "o1", created: true };
    },
  };
  const row = () => ({ data: sale.order, error: null });
  const query = { select: () => query, update: () => query, eq: () => query, then: (done) => done(row()), maybeSingle: async () => row() };
  sale.db = {
    from: () => query,
    rpc: async (name, args) => {
      assert.deepEqual([name, args], ["cancel_unpaid_order", { p_stripe_session_id: "cs_1" }]);
      const count = sale.order ? 1 : 0;
      sale.order = null;
      return { data: count, error: null };
    },
  };
  sale.stripe = {
    checkout: { sessions: { retrieve: async () => sale.session(), listLineItems: async function* () {} } },
    paymentIntents: {
      retrieve: async () => structuredClone(intent),
      update: async (id, { metadata }) => Object.assign(intent.metadata, metadata),
      cancel: async () => { if (intent.status !== "requires_capture") throw final("payment_intent_unexpected_state"); intent.status = "canceled"; },
      capture: async () => {
        if (sale.captureError) throw sale.captureError;
        if (intent.status !== "requires_capture") throw final("payment_intent_unexpected_state");
        intent.status = "succeeded";
      },
    },
  };
  sale.pay = createPay({ app: "events", stripe: sale.stripe, store: {}, livemode: false });
  globalThis.__sale = sale;
});

test("a card that passes is booked, charged and gets its tickets", async () => {
  const result = await fulfillCheckoutSession("cs_1");
  assert.deepEqual([result.ok, result.orderId, sale.intent.status], [true, "o1", "succeeded"]);
  assert.deepEqual(sale.emails, ["ada@example.test"]);
});

test("the webhook arriving after the page neither charges nor emails again", async () => {
  const held = sale.session();
  await fulfillCheckoutSession("cs_1");
  const again = await fulfillCheckoutSession("cs_1", { source: "webhook", checkoutSession: held });
  assert.deepEqual([again.ok, again.orderId], [true, "o1"]);
  assert.deepEqual(sale.emails, ["ada@example.test"]);
});

test("a wrong address is refused without a charge or a booking, and says what to check", async () => {
  sale.intent.latest_charge.payment_method_details.card.checks.address_line1_check = "fail";
  const result = await fulfillCheckoutSession("cs_1");
  assert.deepEqual([result.ok, result.paid, result.refused, sale.intent.status, sale.order], [false, false, true, "canceled", null]);
  assert.match(result.error, /billing address and security code/);
  assert.match(result.error, /haven't been charged/);
  // The same answer after a reload, and the webhook has nothing to repair.
  assert.equal((await fulfillCheckoutSession("cs_1", { source: "webhook", checkoutSession: sale.session() })).refused, true);
  assert.equal(sale.alerts, 0);
});

test("sold out before the charge means no charge and no refund to chase", async () => {
  sale.buy = () => ({ ok: false, soldOut: true });
  const result = await fulfillCheckoutSession("cs_1", { source: "webhook", checkoutSession: sale.session() });
  assert.deepEqual([result.ok, result.paid, result.soldOut, sale.intent.status], [false, false, true, "canceled"]);
  assert.match(result.error, /haven't been charged/);
  assert.equal(sale.alerts, 0);
});

test("a charge the bank turns down cancels the booking", async () => {
  sale.captureError = final("charge_expired_for_capture");
  const result = await fulfillCheckoutSession("cs_1");
  assert.deepEqual([result.ok, result.paid, sale.order, sale.intent.status], [false, false, null, "canceled"]);
  assert.match(result.error, /couldn't be charged/);
  assert.deepEqual(sale.emails, []);
});

test("a booking that fails for another reason keeps the hold and is tried again", async () => {
  const works = sale.buy;
  sale.buy = () => ({ ok: false, error: "database busy" });
  await assert.rejects(fulfillCheckoutSession("cs_1", { source: "webhook", checkoutSession: sale.session() }), /database busy/);
  const page = await fulfillCheckoutSession("cs_1");
  assert.deepEqual([page.ok, page.retry, sale.intent.status], [false, true, "requires_capture"]);
  sale.buy = works;
  assert.equal((await fulfillCheckoutSession("cs_1")).ok, true);
  assert.equal(sale.intent.status, "succeeded");
});
