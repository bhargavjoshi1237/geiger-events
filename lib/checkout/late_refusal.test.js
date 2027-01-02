import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Express Lane: the payment form collects the email, so whether the buyer may book is only known once the money has moved.

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const stub = (...names) => js(names.map((n) => `export const ${n}=()=>null;`).join(""));
const mocks = {
  "@/lib/orders/group_requests": stub("recordGroupOrder"),
  "@/lib/orders/invoices": stub("sendAutomaticInvoice"),
  "@/lib/orders/plans": stub("openPlan"),
  "@/lib/orders/affiliate": stub("recordAffiliateSale"),
  "@/components/internal/screens/events/sample_data": js("export const formatDate=(d)=>d;"),
  "@/lib/email/notifications": stub("sendNotificationEmail"),
  "@/lib/email/client": js("export const sendSuiteEmail=async(m)=>{globalThis.__late.mail(m);return {ok:true};};"),
  "@/lib/notifications/server": js("export const notifyPaymentUnfulfilled=async(m)=>{globalThis.__late.told.push(m);};export const notifyRegistrationPending=()=>null;export const notifyTicketSold=()=>null;"),
  "@/lib/pay/server": js("export const channelFromParam=(a)=>({kind:'connected',stripeAccount:a});export const confirmChannel=async()=>true;export const stripeForChannel=(c)=>({stripe:globalThis.__late.stripe,options:{stripeAccount:c.stripeAccount}});export const pay={holds:{isHeld:(s)=>s.held,release:async()=>{globalThis.__late.released++;return true;}},gateway:()=>({label:'Square',payments:globalThis.__late.gateway})};"),
  "@/lib/waitlist/serve": stub("settleWaitlistPayment"),
  "@/lib/events/sale_event": stub("getSaleEvent"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__late.db;"),
  "@/lib/supabase/events": js("export const getEvent=async()=>({id:'e1',projectId:'p1',name:'Gala <1>',organizer:'Ada & Co'});"),
  "@/lib/supabase/order_seats": stub("seatsForOrders"),
  "@/lib/supabase/orders": js("export const buyTicket=async(o)=>{globalThis.__late.booked=o;return {ok:true,orderId:'o1',created:true};};"),
  "@/lib/supabase/registrations": stub("registerForEvent"),
  "@/lib/supabase/ticket_questions": stub("linkTicketAnswers"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { fulfillPayment } = await import("./fulfill.js");

function world({ code = null, order = null, unreadable = false, refundFails = false } = {}) {
  const w = { code, order, told: [], refunds: [], released: 0, asked: [], mails: new Map(), booked: null, refunded: false, refundFails };
  // The email service drops a second message with the same key.
  w.mail = (m) => w.mails.has(m.idempotencyKey) || w.mails.set(m.idempotencyKey, m);
  w.stripe = {
    refunds: {
      create: async (body, options) => {
        if (w.refundFails) throw new Error("Stripe is down");
        if (w.refunded) throw Object.assign(new Error("already"), { code: "charge_already_refunded" });
        w.refunded = true;
        w.refunds.push([body, options]);
        return { status: "succeeded" };
      },
    },
    paymentIntents: { retrieve: async () => ({ latest_charge: { refunded: w.refunded } }) },
  };
  const q = { select: () => q, eq: () => q, is: () => q, update: () => q, maybeSingle: async () => ({ data: w.order, error: null }), then: (ok) => ok({ data: [], error: null }) };
  w.db = { from: () => q, rpc: async (...a) => (w.asked.push(a), unreadable ? { error: { message: "down" } } : { data: w.code, error: null }) };
  globalThis.__late = w;
  return w;
}

const pay = (source = "webhook", meta = {}, session = {}) =>
  fulfillPayment("acct_1", "cs_1", {
    source,
    defer: () => {},
    checkoutSession: {
      id: "cs_1", payment_status: "paid", payment_intent: "pi_1", amount_total: 4500, currency: "usd",
      customer_details: { email: "bo@x.test", name: "Bo" }, metadata: { eventId: "e1", ticketId: "t1", express: "1", email: "", ...meta },
      ...session,
    },
  });

test("a blocked Express buyer gets everything back, and one email saying why", async () => {
  const w = world({ code: "blocked" });
  const first = await pay("webhook");
  const again = await pay("return");
  assert.deepEqual(w.asked[0], ["booking_refusal", { p_event: "e1", p_email: "bo@x.test", p_kind: "checkout" }]);
  assert.equal(w.booked, null);
  assert.equal(w.refunds.length, 1);
  const [body, options] = w.refunds[0];
  assert.deepEqual([body.payment_intent, "amount" in body, options.stripeAccount], ["pi_1", false, "acct_1"]);
  assert.deepEqual([first.ok, first.paid, Boolean(first.retry)], [false, true, false]);
  assert.match(first.error, /can't be used to register.*refunded your payment in full/);
  assert.deepEqual(again, first);
  const mails = [...w.mails.values()];
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, "bo@x.test");
  assert.match(mails[0].html, /can't be used to register/);
  assert.match(mails[0].html, /\$45\.00 has been refunded in full/);
  assert.match(mails[0].html, /Gala &lt;1&gt;/);
});

test("a card that is only on hold is let go, and the buyer hears they weren't charged", async () => {
  const w = world({ code: "blocked" });
  const result = await pay("webhook", {}, { payment_status: "unpaid", held: true });
  assert.deepEqual([result.paid, w.released, w.refunds.length, w.booked], [false, 1, 0, null]);
  assert.match(result.error, /haven't been charged/);
  assert.match([...w.mails.values()][0].html, /on hold has been let go/);
});

test("Square and PayPal payments follow the same rule", async () => {
  const ID = "0b6cdb0e-0000-4000-8000-000000000001";
  const through = async (status) => {
    const w = world({ code: "blocked" });
    const record = { id: ID, project_id: "p1", amount: 4500, amount_refunded: 0, currency: "usd", status: "succeeded", metadata: { eventId: "e1", ticketId: "t1" } };
    w.gateway = {
      get: async () => record,
      read: async () => ({ status, externalId: "sq_1", buyer: { name: "Bo", email: "bo@x.test" } }),
      release: async () => (w.released++, true),
      refund: async ({ key }) => { w.refunds.push(key); record.amount_refunded = 4500; },
    };
    const results = [await fulfillPayment("square", ID, { source: "webhook" }), await fulfillPayment("square", ID, { source: "return" })];
    return { w, results };
  };
  const held = await through("held");
  assert.deepEqual([held.w.refunds.length, held.w.booked, held.results[0].paid], [0, null, false]);
  const charged = await through("charged");
  assert.deepEqual([charged.w.refunds, charged.w.booked, charged.results[1].paid], [[`back:${ID}`], null, true]);
  assert.equal(charged.w.mails.size, 1);
});

test("someone already waiting is refused too; a form that closed since isn't their fault", async () => {
  const w = world({ code: "waitlisted" });
  assert.equal((await pay()).ok, false);
  assert.equal(w.refunds.length, 1);
  const late = world({ code: "form_late" });
  assert.equal((await pay()).ok, true);
  assert.deepEqual([late.refunds.length, late.booked.email], [0, "bo@x.test"]);
});

test("a payment that went back can't book later, even once the buyer is allowed again", async () => {
  const w = world({ code: "blocked" });
  await pay();
  w.code = null;
  const result = await pay("return");
  assert.deepEqual([result.ok, w.booked], [false, null]);
  assert.match(result.error, /was refunded/);
});

test("an order that is already booked is never refunded", async () => {
  const w = world({ code: "blocked", order: { id: "o1" } });
  assert.equal((await pay()).orderId, "o1");
  assert.deepEqual([w.refunds.length, w.asked.length, w.mails.size], [0, 0, 0]);
});

test("a buyer whose email was known at the start isn't checked again", async () => {
  const w = world({ code: "blocked" });
  assert.equal((await pay("webhook", { email: "ada@x.test" })).ok, true);
  assert.equal(w.asked.length, 0);
});

test("without an answer nothing is booked, and Stripe is asked to try again", async () => {
  const w = world({ unreadable: true });
  await assert.rejects(pay(), /booking_refusal/);
  assert.deepEqual([w.booked, w.refunds.length], [null, 0]);
});

test("a refund that fails is never called done: the team hears, and the next delivery tries again", async () => {
  const w = world({ code: "blocked", refundFails: true });
  await assert.rejects(pay(), /Stripe is down/);
  assert.equal(w.mails.size, 0);
  assert.deepEqual([w.told[0].paymentId, w.told[0].buyerName], ["pi_1", "Bo"]);
  w.refundFails = false;
  assert.equal((await pay()).ok, false);
  assert.deepEqual([w.refunds.length, w.mails.size], [1, 1]);
});
