import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Every payment of a plan is taken once, and none is taken after the order is over.

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/checkout/channel": js("export const HELD_SESSION_MS=31*60000;"),
  "@/lib/conference/sponsorship_server": js("export const noteSponsorDispute=async()=>{};export const noteSponsorRefund=async()=>false;"),
  "@/lib/live/room_sales_server": js("export const noteRoomDispute=async()=>false;export const noteRoomRefund=async()=>false;"),
  "@/lib/control/queries": js("export const freeOrderPlaces=async(_db,id)=>{globalThis.__plan.freed.push(id);};"),
  "@/lib/email/client": js("export const sendSuiteEmail=async(mail)=>{globalThis.__plan.mails.push(mail.template);return {ok:true};};"),
  "@/lib/orders/seat_change_payments": js("export const paidSeatChanges=async()=>[];"),
  "@/lib/pay/open_checkout": js("export const openCheckout=async(page)=>{globalThis.__plan.page=page;return 'https://pay.test';};"),
  "@/lib/pay/server": js("export const pay={};export const confirmChannel=async()=>true;export const saleChannel=async()=>({channel:{kind:'connected'}});export const stripeForChannel=()=>({stripe:globalThis.__plan.stripe,options:{}});"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__plan.db;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    if (/^\.\/\w+$/.test(specifier) && !context.parentURL?.includes("node_modules")) return next(`${specifier}.js`, context);
    return next(specifier, context);
  },
});
const { chargeInstallments, payInstallment, settleInstallment } = await import("./plans.js");
const { refundOrder } = await import("./refund.js");
const { recordOutsideRefunds } = await import("./stripe_events.js");

const SOON = "2099-01-01T00:00:00.000Z";
let w;
beforeEach(() => {
  const payment = (seq, over) => ({
    id: `p${seq}`, seq, order_id: "o1", event_id: "e1", project_id: "pr1", amount: 4000, late_fee: 0, refunded: 0, currency: "usd", due_at: SOON, next_attempt_at: null, status: "scheduled", attempts: 1,
    channel: "connected", stripe_account: "acct_1", customer_id: "cus_1", payment_method_id: "pm_1", payment_intent_id: null, pay_token: `t${seq}`, ...over,
  });
  w = globalThis.__plan = { freed: [], mails: [], charged: [], sentBack: [], earlier: [], due: [], page: null };
  w.tables = {
    event_orders: [{ id: "o1", event_id: "e1", project_id: "pr1", total: 100, refunded_total: 0, status: "confirmed", cancelled_at: null, buyer_email: "ada@example.test", metadata: { plan: { payments: 3 } }, stripe_session_id: "cs_1", stripe_payment_intent_id: "pi_0", stripe_payment_details: { channel: "connected", stripeAccount: "acct_1" }, event: { id: "e1", name: "Gala" } }],
    order_installments: [payment(0, { amount: 2000, status: "paid", payment_intent_id: "pi_0", attempts: 0 }), payment(1), payment(2)],
    events: [{ id: "e1", project_id: "pr1" }],
    order_refunds: [], order_events: [], seat_changes: [],
  };
  const order = () => w.tables.event_orders[0];
  w.db = {
    from(name) {
      let list = w.tables[name];
      let patch = null;
      let one = false;
      const keep = (fn) => ((list = list.filter(fn)), chain);
      const chain = {
        select: () => chain, order: () => chain, limit: () => chain,
        insert: (row) => (w.tables[name].push(row), chain),
        update: (row) => ((patch = row), chain),
        eq: (k, v) => keep((r) => r[k] === v), in: (k, v) => keep((r) => v.includes(r[k])), is: (k, v) => keep((r) => (r[k] ?? null) === v), not: (k) => keep((r) => r[k] != null),
        single: () => ((one = true), chain), maybeSingle: () => ((one = true), chain),
        then(done) {
          if (patch) for (const row of list) Object.assign(row, patch);
          const rows = list.map((r) => ({ ...r }));
          return done({ data: one ? rows[0] || null : rows, error: null });
        },
      };
      return chain;
    },
    async rpc(name, args) {
      if (name === "claim_installments") {
        const rows = w.tables.order_installments.filter((r) => w.due.includes(r.id) && ["scheduled", "charging"].includes(r.status));
        for (const row of rows) row.status = "charging";
        return { data: rows.map((r) => ({ ...r })), error: null };
      }
      if (w.tables.order_refunds.some((r) => r.stripe_refund_id === args.p_stripe_refund_id)) return { data: { ok: true, refunded_total: order().refunded_total, order_total: 100 }, error: null };
      w.tables.order_refunds.push({ order_id: "o1", amount: args.p_amount, stripe_refund_id: args.p_stripe_refund_id });
      order().refunded_total += args.p_amount;
      return { data: { ok: true, refunded_total: order().refunded_total, order_total: 100 }, error: null };
    },
  };
  w.stripe = {
    checkout: { sessions: { retrieve: async () => ({ id: "cs_1", payment_status: "paid", payment_intent: "pi_0", currency: "usd", metadata: { eventId: "e1" } }) } },
    paymentIntents: {
      list: async () => ({ data: w.earlier }),
      create: async (p, { idempotencyKey }) => (w.charged.push([p.metadata.installmentId, p.amount, idempotencyKey]), w.whileCharging?.(), { id: `pi_auto_${p.metadata.installmentId}`, amount: p.amount, status: "succeeded" }),
    },
    refunds: {
      list: async () => ({ data: w.outside || [] }),
      create: async (p) => (w.sentBack.push([p.payment_intent, p.amount ?? "all"]), { id: `re_${w.sentBack.length}`, amount: p.amount, status: "succeeded" }),
    },
  };
});
const row = (seq) => w.tables.order_installments[seq];
const order = () => w.tables.event_orders[0];
const paidOnPage = (intent, seq = 1) => settleInstallment({ id: `cs_${intent}`, payment_intent: intent, amount_total: 4000, metadata: { installmentId: `p${seq}` } }, { channel: { kind: "connected", stripeAccount: "acct_1" }, confirm: async () => true });

test("a payment made twice from the email is kept once and the second one is refunded", async () => {
  await paidOnPage("pi_a");
  await paidOnPage("pi_a");
  assert.deepEqual([row(1).status, row(1).payment_intent_id, w.sentBack], ["paid", "pi_a", []]);
  await paidOnPage("pi_b");
  assert.deepEqual([row(1).payment_intent_id, w.sentBack, w.mails], ["pi_a", [["pi_b", "all"]], ["events.installment_returned"]]);
});

test("while the buyer has the payment page open, the saved card isn't charged", async () => {
  row(1).next_attempt_at = new Date().toISOString();
  assert.equal((await payInstallment("t1", "https://x.test")).url, "https://pay.test");
  assert.ok(Date.parse(row(1).next_attempt_at) > w.page.expiresAt, "the next try comes after the page has closed");
  row(1).status = "charging";
  w.page = null;
  assert.equal((await payInstallment("t1", "https://x.test")).status, 409);
  assert.equal(w.page, null);
});

test("a payment that came in while the card was being charged sends the card's money back", async () => {
  w.due = ["p1"];
  w.whileCharging = () => Object.assign(row(1), { status: "paid", payment_intent_id: "pi_page" });
  await chargeInstallments();
  assert.deepEqual([row(1).payment_intent_id, w.sentBack], ["pi_page", [["pi_auto_p1", "all"]]]);
});

test("a charge that went through but wasn't saved is saved now, not made again", async () => {
  w.due = ["p1"];
  w.earlier = [{ id: "pi_lost", amount: 4000, status: "succeeded", metadata: { installmentId: "p1" } }];
  assert.equal((await chargeInstallments()).paid, 1);
  assert.deepEqual([w.charged, row(1).status, row(1).payment_intent_id], [[], "paid", "pi_lost"]);
});

test("nothing is kept for an order that closed in the meantime", async () => {
  w.due = ["p1"];
  w.whileCharging = () => Object.assign(order(), { status: "cancelled", cancelled_at: SOON });
  await chargeInstallments();
  assert.deepEqual([row(1).status, w.sentBack], ["cancelled", [["pi_auto_p1", "all"]]]);
  row(2).status = "cancelled";
  await paidOnPage("pi_late", 2);
  assert.deepEqual([row(2).status, w.sentBack.at(-1)], ["cancelled", ["pi_late", "all"]]);
});

test("refunding everything paid so far ends the plan; refunding a part doesn't", async () => {
  const refund = (amount) => refundOrder({ orderId: "o1", body: { amount, method: "original" }, actor: "staff" });
  await refund(5);
  assert.deepEqual([order().cancelled_at, w.freed], [null, []]);
  await assert.rejects(refund(50), (e) => e.code === "invalid_state" && /\$15/.test(e.message));
  await refund(15);
  assert.ok(order().cancelled_at);
  assert.deepEqual([order().status, w.freed, w.sentBack], ["cancelled", ["o1"], [["pi_0", 500], ["pi_0", 1500]]]);
  w.due = ["p1"];
  await chargeInstallments();
  assert.deepEqual(w.charged, []);
});

test("a deposit refunded in the Stripe dashboard ends the plan too", async () => {
  w.outside = [{ id: "re_out", amount: 2000, currency: "usd", status: "succeeded", metadata: {} }];
  const message = { data: { object: { payment_intent: "pi_0", amount_refunded: 2000 } } };
  await recordOutsideRefunds(message, "acct_1");
  assert.deepEqual([order().refunded_total, order().status, w.freed, row(0).refunded], [20, "cancelled", ["o1"], 2000]);
  await recordOutsideRefunds(message, "acct_1");
  assert.deepEqual([order().refunded_total, w.freed], [20, ["o1"]]);
});
