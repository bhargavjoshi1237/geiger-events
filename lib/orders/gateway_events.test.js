import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/control/queries": js("export const freeOrderPlaces=async(_db,id)=>{globalThis.__after.freed.push(id);};"),
  "@/lib/conference/sponsorship_server": js("export const noteSponsorDispute=()=>null;export const noteSponsorRefund=()=>null;"),
  "@/lib/live/room_sales_server": js("export const noteRoomDispute=async()=>false;export const noteRoomRefund=async()=>false;"),
  "@/lib/pay/server": js("export const stripeForChannel=()=>null;"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__after.db;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { recordGatewayDispute, recordGatewayRefund } = await import("./gateway_events.js");

const order = (over = {}) => ({ id: "o1", event_id: "e1", project_id: "p1", total: 40, refunded_total: 0, metadata: {}, session: "pay1", ...over });
const payment = (over = {}) => ({ id: "pay1", provider: "square", amount: 4000, amount_refunded: 1500, currency: "usd", details: { refunds: [] }, ...over });
const SQUARE = { refund: { id: "r1" }, provider: "Square" };

// Just enough of a database: orders, their refunds and disputes.
let w;
beforeEach(() => {
  w = globalThis.__after = { orders: [order()], refunds: [], disputes: [], log: [], freed: [] };
  const query = (table) => {
    const filters = [];
    const rows = () => (table === "event_orders" ? w.orders : table === "order_refunds" ? w.refunds : []).filter((r) => filters.every((f) => f(r)));
    const q = {
      select: () => q, order: () => q,
      eq: (column, value) => (filters.push((r) => (column === "stripe_session_id" ? r.session : column === "metadata->group->>id" ? r.metadata.group?.id : r[column]) === value), q),
      in: (column, values) => (filters.push((r) => values.includes(r[column])), q),
      maybeSingle: async () => ({ data: rows()[0] || null, error: null }),
      then: (done) => done({ data: rows(), error: null }),
      insert(row) {
        const known = table === "order_disputes" && w.disputes.some((d) => d.stripe_dispute_id === row.stripe_dispute_id);
        if (!known) (table === "order_disputes" ? w.disputes : w.log).push(row);
        const result = known ? { data: null, error: { code: "23505" } } : { data: { id: "d1" }, error: null };
        return { select: () => ({ single: async () => result }), then: (done) => done(result) };
      },
    };
    return q;
  };
  w.db = {
    from: query,
    rpc: async (_name, a) => {
      const total = () => ({ data: [{ ok: true, refunded_total: w.refunds.filter((r) => r.order_id === a.p_order_id).reduce((sum, r) => sum + r.amount, 0), order_total: w.orders.find((o) => o.id === a.p_order_id).total }], error: null });
      if (w.refunds.some((r) => r.ref === a.p_stripe_refund_id)) return total();
      w.refunds.push({ order_id: a.p_order_id, amount: a.p_amount, method: a.p_method, ref: a.p_stripe_refund_id, actor: a.p_actor, reason: a.p_reason });
      return total();
    },
  };
});
const recorded = () => w.refunds.map((r) => [r.order_id, r.amount, r.ref]);

test("a refund made in Square is recorded on the order once", async () => {
  await recordGatewayRefund(payment(), SQUARE);
  await recordGatewayRefund(payment(), SQUARE);
  assert.deepEqual(recorded(), [["o1", 15, "r1"]]);
  assert.deepEqual([w.refunds[0].actor, w.refunds[0].reason], ["Square", "Refunded in Square"]);
  await recordGatewayRefund(payment({ amount_refunded: 4000 }), { refund: { id: "r2" }, provider: "Square" });
  assert.deepEqual(recorded()[1], ["o1", 25, "r2"]);
  assert.deepEqual(w.freed, ["o1"], "its seats go back once nothing is left on the order");
});

test("a refund Geiger sent is left to the code that sent it", async () => {
  const sent = payment({ details: { refunds: [{ id: "r1", amount: 1500, tag: "o1" }] } });
  assert.equal(await recordGatewayRefund(sent, SQUARE), 0);
  assert.deepEqual(recorded(), []);
});

test("a payment with no order, like one that was given back, records nothing", async () => {
  w.orders = [];
  assert.equal(await recordGatewayRefund(payment(), SQUARE), 0);
});

test("a group booking's refund is spread over the people in it", async () => {
  const group = { metadata: { group: { id: "g1" } }, total: 10 };
  w.orders = [order({ ...group }), order({ ...group, id: "o2", session: null }), order({ ...group, id: "o3", session: null })];
  await recordGatewayRefund(payment(), SQUARE);
  assert.deepEqual(recorded(), [["o1", 10, "r1"], ["o2", 5, "r1:o2"]]);
});

test("an order charged in another currency gets its refund back at the same rate", async () => {
  w.orders = [order({ metadata: { charge: { currency: "eur", rate: 0.5 } } })];
  await recordGatewayRefund(payment({ currency: "eur", amount: 2000, amount_refunded: 1000 }), { provider: "PayPal" });
  assert.deepEqual(recorded(), [["o1", 20, "pay1:1000"]]);
});

test("a dispute opened at the provider shows on the order, once", async () => {
  await recordGatewayDispute(payment(), { provider: "Square" });
  await recordGatewayDispute(payment(), { provider: "Square" });
  assert.equal(w.disputes.length, 1);
  assert.deepEqual([w.disputes[0].order_id, w.disputes[0].amount, w.disputes[0].status, w.log.length], ["o1", 40, "Needs response", 1]);
});

test("rounding between two currencies never looks like another refund", async () => {
  w.orders = [order({ metadata: { charge: { currency: "eur", rate: 0.1 } } })];
  w.refunds = [{ order_id: "o1", amount: 10.05, method: "original" }];
  assert.equal(await recordGatewayRefund(payment({ currency: "eur", amount: 400, amount_refunded: 101 }), { provider: "PayPal" }), 0);
  assert.equal(await recordGatewayRefund(payment({ currency: "eur", amount: 400, amount_refunded: 201 }), { provider: "PayPal" }), 1);
  assert.equal(w.refunds[1].amount, 10);
});
