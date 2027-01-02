import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// A season ticket is one payment behind several orders. Refunding one of them has to find that payment, and only for orders it really covers.

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/control/queries": js("export const freeOrderPlaces=async(_db,id)=>{globalThis.__r.released.push(id);};"),
  "@/lib/orders/seat_change_payments": js("export const paidSeatChanges=async()=>[];"),
  "@/lib/pay/server": js("export const pay={gateway:()=>null};export const confirmChannel=async()=>true;export const stripeForChannel=(c)=>({stripe:globalThis.__r.stripe,options:{stripeAccount:c.stripeAccount}});"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__r.db;"),
  "@/lib/conference/sponsorship_server": js("export const noteSponsorDispute=async()=>{};export const noteSponsorRefund=async()=>false;"),
  "@/lib/live/room_sales_server": js("export const noteRoomDispute=async()=>false;export const noteRoomRefund=async()=>false;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    if (specifier.startsWith("./") && !/\.\w+$/.test(specifier)) return next(`${specifier}.js`, context);
    return next(specifier, context);
  },
});
const { refundOrder } = await import("./refund.js");
const { recordOutsideRefunds } = await import("./stripe_events.js");

const SEASON = "11111111-1111-4111-8111-111111111111";
const order = (n, over = {}) => ({
  id: `o${n}`, event_id: `e${n}`, project_id: "p1", total: 80, refunded_total: 0, status: "confirmed", cancelled_at: null, quantity: 2, ticket_price: 40,
  metadata: { season: { id: SEASON, index: n - 1, events: 3 } }, stripe_session_id: n === 1 ? "cs_1" : null, stripe_payment_intent_id: "pi_1",
  stripe_payment_details: n === 1 ? { channel: "connected", stripeAccount: "acct_1" } : null, ...over,
});

function world({ orders = [order(1), order(2), order(3)], covers = ["o1", "o2", "o3"] } = {}) {
  const r = { orders, refunds: [], sent: [], released: [] };
  const rows = { event_orders: () => r.orders, season_orders: () => [{ id: SEASON, project_id: "p1", status: "Booked", order_ids: covers }], events: () => [1, 2, 3, 9].map((n) => ({ id: `e${n}`, project_id: "p1" })), order_refunds: () => r.refunds };
  r.db = {
    rpc: async (_name, a) => {
      const row = r.orders.find((o) => o.id === a.p_order_id);
      if (a.p_stripe_refund_id && r.refunds.some((x) => x.stripe_refund_id === a.p_stripe_refund_id)) return { data: [{ ok: true, refunded_total: row.refunded_total, order_total: row.total }], error: null };
      const amount = Math.min(a.p_amount, row.total - row.refunded_total);
      if (amount <= 0) return { data: [{ ok: false }], error: null };
      row.refunded_total += amount;
      r.refunds.push({ order_id: row.id, amount, stripe_refund_id: a.p_stripe_refund_id });
      return { data: [{ ok: true, refunded_total: row.refunded_total, order_total: row.total }], error: null };
    },
    from: (table) => {
      let list = rows[table]?.() || [];
      let one = false;
      let columns = null;
      // Only the columns asked for come back, as from the real database.
      const pick = (row) => (columns ? Object.fromEntries(columns.map((c) => [c, row[c]])) : { ...row });
      const keep = (fn) => ((list = list.filter(fn)), chain);
      const chain = {
        select: (names) => ((columns = names.includes(":") ? null : names.split(",").map((c) => c.trim())), chain), order: () => chain, limit: (n) => ((list = list.slice(0, n)), chain), update: () => chain,
        eq: (k, v) => (k.includes("->") ? chain : keep((x) => x[k] === v)),
        in: (k, v) => keep((x) => v.includes(x[k])),
        not: (k) => keep((x) => x[k] != null),
        is: (k, v) => keep((x) => (x[k] ?? null) === v),
        maybeSingle: () => ((one = true), chain),
        then: (ok, no) => Promise.resolve({ data: one ? (list[0] ? pick(list[0]) : null) : list.map(pick), error: null }).then(ok, no),
      };
      return chain;
    },
  };
  r.stripe = {
    checkout: { sessions: { retrieve: async (id, _p, options) => ((r.retrieved = [id, options.stripeAccount]), { id, payment_status: "paid", payment_intent: "pi_1", currency: "usd", metadata: { kind: "season", seasonOrderId: SEASON, eventId: "e1" } }) } },
    refunds: {
      list: async () => ({ data: r.outside || [] }),
      create: async (p) => (r.sent.push(p), { id: `re_${r.sent.length}`, amount: p.amount, status: "succeeded" }),
    },
  };
  globalThis.__r = r;
  return r;
}

test("refunding one event sends back that event's part of the season payment and frees only its seats", async () => {
  const r = world();
  const res = await refundOrder({ orderId: "o2", body: { amount: 80, method: "auto" } });
  assert.deepEqual([res.stripe, res.refundedTotal], [true, 80]);
  assert.deepEqual(r.retrieved, ["cs_1", "acct_1"]);
  assert.deepEqual(r.sent.map((p) => [p.payment_intent, p.amount, p.metadata.orderId]), [["pi_1", 8000, "o2"]]);
  assert.deepEqual(r.released, ["o2"]);
  assert.deepEqual(r.orders.map((o) => o.refunded_total), [0, 80, 0]);
});

test("an order that only claims to be part of a season can't draw on its payment", async () => {
  // Staff can edit order rows, so a made-up link on an order must not be enough.
  const fake = order(9, { stripe_payment_details: null });
  const r = world({ orders: [order(1), fake], covers: ["o1", "o2", "o3"] });
  await assert.rejects(refundOrder({ orderId: "o9", body: { amount: 80, method: "original" } }), /wasn't paid online/);
  const borrowed = order(9, { stripe_session_id: "cs_1", stripe_payment_details: { channel: "connected", stripeAccount: "acct_1" } });
  const r2 = world({ orders: [order(1), borrowed] });
  await assert.rejects(refundOrder({ orderId: "o9", body: { amount: 80, method: "original" } }), /couldn't match this order/);
  assert.deepEqual([r.sent, r2.sent], [[], []]);
});

test("a refund made in Stripe is shared over the season's orders, and the same notice twice adds nothing", async () => {
  const r = world();
  r.outside = [{ id: "re_out", amount: 20000, currency: "usd", status: "succeeded", metadata: {} }];
  const notice = { data: { object: { payment_intent: "pi_1", amount_refunded: 20000 } } };
  await recordOutsideRefunds(notice, "acct_1");
  assert.deepEqual(r.orders.map((o) => o.refunded_total), [80, 80, 40]);
  await recordOutsideRefunds(notice, "acct_1");
  assert.deepEqual(r.orders.map((o) => o.refunded_total), [80, 80, 40]);
});

test("a refund made in Stripe on an ordinary order is recorded as before", async () => {
  const r = world({ orders: [order(1, { metadata: {} })] });
  r.outside = [{ id: "re_out", amount: 3000, currency: "usd", status: "succeeded", metadata: {} }];
  await recordOutsideRefunds({ data: { object: { payment_intent: "pi_1", amount_refunded: 3000 } } }, "acct_1");
  assert.deepEqual(r.refunds, [{ order_id: "o1", amount: 30, stripe_refund_id: "re_out" }]);
});
