import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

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
  "@/lib/email/notifications": js("export const sendNotificationEmail=async(m)=>{globalThis.__sale.emails.push(m);return {ok:true};};"),
  "@/lib/notifications/server": stub("notifyPaymentUnfulfilled", "notifyRegistrationPending", "notifyTicketSold"),
  "@/lib/events/registration_answers": stub("splitRegistrationAnswers"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__sale.db;"),
  "@/lib/supabase/events": js("export const getEvent=async()=>globalThis.__sale.event;"),
  "@/lib/supabase/order_seats": js("export const seatsForOrders=async()=>new Map();"),
  "@/lib/supabase/orders": js("export const buyTicket=async(o)=>globalThis.__sale.buy(o);"),
  "@/lib/supabase/registrations": stub("registerForEvent"),
  "@/lib/supabase/ticket_questions": stub("linkTicketAnswers"),
  "@/lib/pay/server": js("export const channelFromParam=()=>null;export const confirmChannel=()=>true;export const stripeForChannel=()=>null;export const pay={gateway:(id)=>({label:id,payments:globalThis.__sale.by?.[id]||globalThis.__sale.payments})};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { loadGatewayPayment } = await import("./payments.js");
const { completeOrder } = await import("./complete.js");

const ID = "0b6cdb0e-0000-4000-8000-000000000001";
let sale;
beforeEach(() => {
  const chain = (result) => new Proxy({}, { get: (_, name) => (name === "then" ? (done) => done(result) : () => chain(result)) });
  sale = {
    status: "held",
    settled: { state: "charged", first: true },
    log: [],
    emails: [],
    saved: null,
    event: { id: "e1", projectId: "p1", name: "Gala" },
    record: {
      id: ID, project_id: "p1", amount: 2000, currency: "usd", details: { returnUrl: "https://x.test/events/e/e1?a=1" },
      metadata: { eventId: "e1", name: "Ada", email: "ada@example.test", ticketName: "Adult", price: "10", quantity: "2", skipReg: "1" },
    },
    buy: (order) => (sale.log.push(["buy", order.stripeSessionId, order.stripePaymentIntentId, order.quantity]), { ok: true, orderId: "o1", created: true }),
    db: {
      from: () => ({
        select: () => chain({ data: null, error: null }),
        update: (patch) => {
          if (patch.stripe_payment_details) sale.saved = patch.stripe_payment_details;
          return chain({ data: [{ id: "o1" }], error: null });
        },
      }),
    },
  };
  sale.payments = {
    get: async () => sale.record,
    read: async () => ({ status: sale.status, externalId: "sq_1", buyer: { name: "Someone Else", email: "other@example.test" }, method: "card", card: { brand: "visa" } }),
    close: async () => (sale.log.push(["close"]), sale.closes ?? true),
    settle: async ({ book }) => (sale.settled.state === "charged" ? { ...sale.settled, booking: await book() } : sale.settled),
  };
  globalThis.__sale = sale;
});
const run = async (options) => {
  const { problem, payment } = await loadGatewayPayment("square", ID, options);
  return problem || completeOrder(payment);
};

test("a held payment is booked under our own payment id, for the person who ordered", async () => {
  const result = await run();
  assert.deepEqual([result.ok, result.orderId, result.email], [true, "o1", "ada@example.test"]);
  assert.deepEqual(sale.log, [["buy", ID, "sq_1", 2]]);
  assert.deepEqual([sale.saved.provider, sale.saved.providerPaymentId, sale.saved.amount], ["square", "sq_1", 2000]);
  assert.equal(sale.emails.length, 1);
  assert.equal(sale.emails[0].data.orderTotal, "20.00");
});

test("a payment nobody made is closed only when the buyer has left the form", async () => {
  sale.status = "open";
  assert.equal((await run()).paid, false);
  assert.deepEqual(sale.log, []);
  assert.match((await run({ closeUnpaid: true })).error, /haven't been charged/);
  assert.deepEqual(sale.log, [["close"]]);
});

test("a payment for another project's event issues nothing", async () => {
  sale.record.project_id = "p2";
  assert.match((await run()).error, /couldn't match/);
  assert.deepEqual(sale.log, []);
});

test("a card type the event refuses is named as the reason", async () => {
  sale.settled = { state: "refused", failed: ["funding"] };
  const result = await run();
  assert.equal(result.refused, true);
  assert.match(result.error, /doesn't take that kind of card/);
  assert.equal("settled" in result, false);
});

// PayPal opened beside a Square form, for the same order.
const CARD = "0b6cdb0e-0000-4000-8000-000000000002";
function beside(card) {
  sale.record.metadata.beside = `square:${CARD}`;
  sale.payments.annotate = async (id, notes) => { sale.log.push(["annotate", notes]); Object.assign(sale.record.metadata, notes); };
  sale.payments.release = async ({ reason }) => (sale.log.push(["release", reason]), true);
  const payments = {
    get: async () => ({ ...sale.record, id: CARD, metadata: { eventId: "e1" } }),
    read: async () => ({ status: card.status, externalId: "sq_2", buyer: {} }),
    close: async () => ((card.status = "closed"), sale.log.push(["close card"]), true),
  };
  sale.by = { square: payments };
}
const runPaypal = async () => {
  const { problem, payment } = await loadGatewayPayment("paypal", ID);
  return problem || completeOrder(payment);
};

test("PayPal is only charged once the card form beside it can't be paid any more", async () => {
  beside({ status: "open" });
  assert.equal((await runPaypal()).ok, true);
  assert.deepEqual(sale.log.map(([what]) => what), ["close card", "annotate", "buy"]);
  sale.log.length = 0;
  await runPaypal();
  assert.deepEqual(sale.log.map(([what]) => what), ["buy"], "the card form is asked about once");
});

test("PayPal is let go when the order was already paid by card", async () => {
  for (const status of ["held", "charged", "waiting"]) {
    sale.log.length = 0;
    beside({ status });
    const result = await runPaypal();
    assert.deepEqual([result.ok, result.paid], [false, false], status);
    assert.deepEqual(sale.log, [["release", "paid_otherwise"]], status);
  }
});

test("a payment that fell through takes its tickets back, however often it's asked", async () => {
  for (const status of ["released", "failed"]) {
    sale.status = status;
    sale.payments.settle = async ({ unbook }) => (await unbook(), { state: "released", reason: "released" });
    sale.db.rpc = async (name, args) => (sale.log.push([name, args.p_stripe_session_id]), { error: null });
    const result = await run();
    assert.deepEqual([result.ok, result.paid], [false, false]);
    assert.deepEqual(sale.log.splice(0), [["cancel_unpaid_order", ID]], status);
  }
});

test("money on hold at an account we were cut off from counts as gone, unless it was charged", async () => {
  sale.payments.read = async () => { throw Object.assign(new Error("Reconnect Square"), { code: "token_missing" }); };
  sale.record.status = "processing";
  assert.equal((await run()).paid, false);
  sale.record.status = "succeeded";
  await assert.rejects(run(), /Reconnect/);
});
