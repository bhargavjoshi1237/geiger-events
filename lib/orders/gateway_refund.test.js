import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/control/queries": js("export const freeOrderPlaces=async(db,id)=>{globalThis.__refund.freed.push(id);};"),
  "@/lib/orders/seat_change_payments": js("export const paidSeatChanges=async()=>[];"),
  "@/lib/pay/server": js("export const confirmChannel=()=>true;export const stripeForChannel=()=>({stripe:null});export const pay={gateway:(id)=>({label:id==='square'?'Square':'PayPal',payments:globalThis.__refund.payments(id)})};"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__refund.db;"),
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

const PAYMENT = "0b6cdb0e-0000-4000-8000-000000000001";
let desk;
beforeEach(() => {
  desk = globalThis.__refund = {
    freed: [],
    asked: [],
    recorded: [],
    saved: [],
    sent: [],
    patches: [],
    order: {
      id: "o1", event_id: "e1", project_id: "p1", total: 20, refunded_amount: 0, currency: "usd", cancelled_at: null,
      stripe_session_id: PAYMENT, stripe_payment_details: { channel: "square", provider: "square" },
    },
    payment: { id: PAYMENT, project_id: "p1", currency: "usd", metadata: { eventId: "e1" } },
    refund: async ({ amount }) => ({ refund: { id: "sq_ref_1", amount, status: "pending" } }),
    payments: (provider) => ({
      get: async (id) => (desk.asked.push([provider, id]), desk.payment),
      refunds: async () => desk.sent,
      refund: async (input) => (desk.asked.push(input), desk.refund(input)),
    }),
    db: {
      from: (table) => {
        const rows = { event_orders: desk.order, events: { id: "e1", project_id: "p1" }, order_refunds: desk.recorded };
        const chain = new Proxy({}, { get: (_, name) => (name === "update" ? (patch) => (desk.patches.push([table, patch]), chain) : name === "then" ? (done) => done({ data: rows[table], error: null }) : () => chain) });
        return chain;
      },
      rpc: async (name, args) => (desk.saved.push(args), { data: { ok: true, refunded_total: args.p_amount, order_total: 20 }, error: null }),
    },
  };
});
const refund = (amount = 20, extra = {}) => refundOrder({ orderId: "o1", body: { amount, method: "auto", ...extra }, actor: "u1" });

test("a Square order is refunded at Square, then saved with Square's refund id", async () => {
  await refund(20);
  assert.deepEqual(desk.asked[0], ["square", PAYMENT]);
  const { paymentId, amount, tag, key } = desk.asked[1];
  assert.deepEqual([paymentId, amount, tag], [PAYMENT, 2000, "o1"]);
  assert.ok(key);
  assert.deepEqual([desk.saved[0].p_amount, desk.saved[0].p_method, desk.saved[0].p_stripe_refund_id], [20, "original", "sq_ref_1"]);
  assert.deepEqual(desk.freed, ["o1"]);
});

test("the same refund asked for twice carries the same key, and the next one doesn't", async () => {
  await refund(5);
  await refund(5);
  desk.recorded = [{ stripe_refund_id: "sq_ref_1" }];
  await refund(5);
  const keys = desk.asked.filter((item) => item.key).map((item) => item.key);
  assert.equal(keys[0], keys[1]);
  assert.notEqual(keys[2], keys[1]);
});

test("a refund that was sent but never saved is saved now instead of sent again", async () => {
  desk.sent = [{ id: "old", tag: "o1", amount: 500, status: "succeeded" }, { id: "bounced", tag: "o1", amount: 500, status: "failed" }];
  await assert.rejects(refund(20), (e) => e.code === "earlier_refund");
  assert.equal(desk.saved[0].p_stripe_refund_id, "old");
  assert.equal(desk.saved[0].p_amount, 5);
  assert.equal(desk.asked.filter((item) => item.key).length, 0);
});

test("an order that names somebody else's payment refunds nothing", async () => {
  desk.payment = { ...desk.payment, project_id: "p2" };
  await assert.rejects(refund(), (e) => e.code === "invalid_state" && /Square/.test(e.message));
  desk.payment = { ...desk.payment, project_id: "p1", metadata: { eventId: "e2" } };
  await assert.rejects(refund(), (e) => e.code === "invalid_state");
  assert.equal(desk.saved.length, 0);
});

test("a refusal says why; anything unclear never claims that nothing was sent", async (t) => {
  t.mock.method(console, "error", () => {});
  desk.order.stripe_payment_details = { channel: "paypal" };
  desk.refund = async () => { throw Object.assign(new Error("Your PayPal balance is too low for this refund."), { name: "PayError", status: 422, code: "REFUND_FAILED_INSUFFICIENT_FUNDS", final: true }); };
  await assert.rejects(refund(), (e) => e.code === "refund_refused" && /balance is too low/.test(e.message));
  desk.refund = async () => { throw new Error("socket hang up"); };
  await assert.rejects(refund(), (e) => e.status === 502 && /PayPal didn't confirm/.test(e.message) && !/hang up/.test(e.message));
  assert.equal(desk.saved.length, 0);
});

test("a full refund gives the places back unless staff keep them, and says so before it's recorded", async () => {
  await refund(20, { restock: false });
  assert.deepEqual([desk.patches, desk.freed], [[["event_orders", { keep_places: true }]], []]);
  desk.patches = [];
  await refund(5);
  assert.deepEqual([desk.patches, desk.freed], [[], []]);
});

test("an order charged in another currency gets its share back in that currency", async () => {
  desk.order.stripe_payment_details = { channel: "paypal" };
  desk.order.metadata = { charge: { currency: "eur", amount: 18, rate: 0.9 } };
  desk.payment.currency = "eur";
  await refund(10);
  assert.equal(desk.asked.find((item) => item.key).amount, 900);
  assert.equal(desk.saved[0].p_amount, 10);
});

test("an order that was never paid online has no card to refund, whatever is asked for", async () => {
  Object.assign(desk.order, { stripe_session_id: null, stripe_payment_details: null });
  await assert.rejects(refund(20, { method: "original" }), (e) => e.code === "invalid_state");
  await refund(20);
  assert.deepEqual([desk.saved.length, desk.saved[0].p_method, desk.asked.length], [1, "manual", 0]);
});
