import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

import { createPay } from "@geiger/pay/server";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const stub = (...names) => js(names.map((n) => `export const ${n}=()=>null;`).join(""));
const mocks = {
  "@/lib/orders/affiliate": stub("recordAffiliateSale"),
  "@/lib/orders/group_requests": stub("recordGroupOrder"),
  "@/lib/orders/invoices": stub("sendAutomaticInvoice"),
  "@/lib/orders/plans": js("export const openPlan=async(p)=>{globalThis.__sale.plan=p;};"),
  "@/lib/events/sale_event": js("export const getSaleEvent=async()=>globalThis.__sale.event;"),
  "@/components/internal/screens/events/sample_data": js("export const formatDate=(d)=>d;"),
  "@/lib/email/notifications": js("export const sendNotificationEmail=async(m)=>{globalThis.__sale.emails.push(m.to);return {ok:true};};"),
  "@/lib/notifications/server": js("export const notifyPaymentUnfulfilled=async()=>{globalThis.__sale.alerts++;};export const notifyRegistrationPending=()=>null;export const notifyTicketSold=()=>null;"),
  "@/lib/events/registration_answers": stub("splitRegistrationAnswers"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__sale.db;"),
  "@/lib/supabase/events": js("export const getEvent=async()=>globalThis.__sale.event;"),
  "@/lib/supabase/order_seats": js("export const seatsForOrders=async()=>new Map();"),
  "@/lib/supabase/orders": js("export const buyTicket=async()=>globalThis.__sale.buy();"),
  "@/lib/supabase/registrations": stub("registerForEvent"),
  "@/lib/supabase/ticket_questions": stub("linkTicketAnswers"),
  "@/lib/waitlist/serve": js("export const serveWaitlist=async()=>0;export const settleWaitlistPayment=null;"),
  "@/lib/pay/server": js("export const confirmChannel=async()=>true;export const channelFromParam=()=>({kind:'demo'});export const stripeForChannel=()=>({stripe:globalThis.__sale.stripe,options:undefined});export const pay={holds:{isHeld:(s)=>globalThis.__sale.pay.holds.isHeld(s),settle:(a)=>globalThis.__sale.pay.holds.settle(a)}};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { fulfillPayment } = await import("../checkout/fulfill.js");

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
    event: { id: "e1", projectId: "p1", name: "Gala" },
    // What a direct look at the events table finds, for when getEvent comes back empty.
    eventRow: { data: { id: "e1" }, error: null },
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
  // Enough of the client for one order: a claim only matches while followed_up_at is empty.
  const orders = () => {
    let patch = null;
    let unclaimedOnly = false;
    const query = {
      select: () => query,
      update: (value) => ((patch = value), query),
      eq: () => query,
      is: (column) => ((unclaimedOnly = column === "followed_up_at"), query),
      maybeSingle: async () => ({ data: sale.order, error: null }),
      then: (done) => {
        const hit = sale.order && !(unclaimedOnly && sale.order.followed_up_at);
        if (hit) Object.assign(sale.order, patch);
        done({ data: hit ? [{ id: sale.order.id }] : [], error: null });
      },
    };
    return query;
  };
  const events = { select: () => events, eq: () => events, is: () => events, maybeSingle: async () => sale.eventRow };
  sale.db = {
    from: (table) => (table === "events" ? events : orders()),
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
  const result = await fulfillPayment("demo", "cs_1");
  assert.deepEqual([result.ok, result.orderId, sale.intent.status], [true, "o1", "succeeded"]);
  assert.deepEqual(sale.emails, ["ada@example.test"]);
});

test("the webhook arriving after the page neither charges nor emails again", async () => {
  const held = sale.session();
  await fulfillPayment("demo", "cs_1");
  const again = await fulfillPayment("demo", "cs_1", { source: "webhook", checkoutSession: held });
  assert.deepEqual([again.ok, again.orderId], [true, "o1"]);
  assert.deepEqual(sale.emails, ["ada@example.test"]);
});

test("a wrong address is refused without a charge or a booking, and says what to check", async () => {
  sale.intent.latest_charge.payment_method_details.card.checks.address_line1_check = "fail";
  const result = await fulfillPayment("demo", "cs_1");
  assert.deepEqual([result.ok, result.paid, result.refused, sale.intent.status, sale.order], [false, false, true, "canceled", null]);
  assert.match(result.error, /billing address and security code/);
  assert.match(result.error, /haven't been charged/);
  // The same answer after a reload, and the webhook has nothing to repair.
  assert.equal((await fulfillPayment("demo", "cs_1", { source: "webhook", checkoutSession: sale.session() })).refused, true);
  assert.equal(sale.alerts, 0);
});

test("sold out before the charge means no charge and no refund to chase", async () => {
  sale.buy = () => ({ ok: false, soldOut: true });
  const result = await fulfillPayment("demo", "cs_1", { source: "webhook", checkoutSession: sale.session() });
  assert.deepEqual([result.ok, result.paid, result.soldOut, sale.intent.status], [false, false, true, "canceled"]);
  assert.match(result.error, /haven't been charged/);
  assert.equal(sale.alerts, 0);
});

test("a charge the bank turns down cancels the booking", async () => {
  sale.captureError = final("charge_expired_for_capture");
  const result = await fulfillPayment("demo", "cs_1");
  assert.deepEqual([result.ok, result.paid, sale.order, sale.intent.status], [false, false, null, "canceled"]);
  assert.match(result.error, /couldn't be charged/);
  assert.deepEqual(sale.emails, []);
});

test("a booking that fails for another reason keeps the hold and is tried again", async () => {
  const works = sale.buy;
  sale.buy = () => ({ ok: false, error: "database busy" });
  await assert.rejects(fulfillPayment("demo", "cs_1", { source: "webhook", checkoutSession: sale.session() }), /database busy/);
  const page = await fulfillPayment("demo", "cs_1");
  assert.deepEqual([page.ok, page.retry, sale.intent.status], [false, true, "requires_capture"]);
  sale.buy = works;
  assert.equal((await fulfillPayment("demo", "cs_1")).ok, true);
  assert.equal(sale.intent.status, "succeeded");
});

test("a charge whose answer got lost on the way back still sends the tickets, once", async () => {
  const { capture } = sale.stripe.paymentIntents;
  sale.stripe.paymentIntents.capture = async () => {
    await capture();
    throw Object.assign(new Error("socket hang up"), { type: "StripeConnectionError" });
  };
  const held = sale.session();
  assert.equal((await fulfillPayment("demo", "cs_1")).ok, true);
  assert.equal((await fulfillPayment("demo", "cs_1", { source: "webhook", checkoutSession: held })).ok, true);
  assert.deepEqual(sale.emails, ["ada@example.test"]);
});

test("a page that dies right after the charge leaves the tickets for the webhook to send", async () => {
  const held = sale.session();
  await fulfillPayment("demo", "cs_1", { defer: () => {} });
  assert.deepEqual(sale.emails, []);
  await fulfillPayment("demo", "cs_1", { source: "webhook", checkoutSession: held });
  assert.deepEqual(sale.emails, ["ada@example.test"]);
});

test("an event that can't be read right now keeps the payment for a retry", async () => {
  const { event } = sale;
  sale.event = null;
  for (const eventRow of [{ data: { id: "e1" }, error: null }, { data: null, error: { message: "timeout" } }]) {
    sale.eventRow = eventRow;
    await assert.rejects(fulfillPayment("demo", "cs_1", { source: "webhook", checkoutSession: sale.session() }), /event/i);
  }
  assert.equal(sale.intent.status, "requires_capture");
  sale.event = event;
  assert.equal((await fulfillPayment("demo", "cs_1")).ok, true);
});

test("a buyer told they weren't charged can't be charged later", async () => {
  const open = { ...sale.session(), status: "open" };
  const expired = [];
  sale.stripe.checkout.sessions.retrieve = async () => open;
  sale.stripe.checkout.sessions.expire = async (id) => { expired.push(id); };
  assert.match((await fulfillPayment("demo", "cs_1")).error, /haven't been charged/);
  assert.deepEqual(expired, []);
  const result = await fulfillPayment("demo", "cs_1", { closeUnpaid: true });
  assert.deepEqual([result.ok, result.paid, expired], [false, false, ["cs_1"]]);
});

test("a payment that went through just before it was closed gets its tickets", async () => {
  let reads = 0;
  sale.stripe.checkout.sessions.retrieve = async () => (reads++ ? sale.session() : { ...sale.session(), status: "open" });
  sale.stripe.checkout.sessions.expire = async () => { throw final("resource_missing"); };
  const result = await fulfillPayment("demo", "cs_1", { closeUnpaid: true });
  assert.deepEqual([result.ok, sale.intent.status], [true, "succeeded"]);
});

test("a payment that can't be closed right now is not reported as unpaid", async () => {
  sale.stripe.checkout.sessions.retrieve = async () => ({ ...sale.session(), status: "open" });
  sale.stripe.checkout.sessions.expire = async () => { throw Object.assign(new Error("offline"), { type: "StripeConnectionError" }); };
  await assert.rejects(fulfillPayment("demo", "cs_1", { closeUnpaid: true }), /offline/);
});
