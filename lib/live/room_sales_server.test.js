import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// The money side of selling one room. Who gets access is decided in the database and checked in room_sales_sql.test.js; here it answers from a small copy.

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const ROWS = "export const rows=async(q,l)=>{const {data,error}=await q;if(error)throw new Error(l+': '+error.message);return data??[];};export const eventById=async()=>globalThis.__room.event;export const recordById=async()=>globalThis.__room.record;";
const mocks = {
  "@/lib/conference/db": js(ROWS),
  "@/lib/conference/links": js("export const isId=(v)=>/^[0-9a-f-]{36}$/.test(v||'');"),
  "@/lib/conference/mail": js("export const p=(t)=>`<p>${t}</p>`;export const factTable=(f)=>f.filter(([,v])=>v).map((x)=>x.join(': ')).join('; ');export const organizerName=async()=>'Ada Events';"),
  "@/lib/email/client": js("export const sendSuiteEmail=async(m)=>globalThis.__room.mail(m);"),
  "@/lib/events/page_access/blocked": js("export const anyBlocked=async(p,e)=>e.some((x)=>globalThis.__room.blocked.includes(x));"),
  "@/lib/events/sale_event": js("export const getSaleEvent=async(id)=>({id,projectId:'p1',currency:'eur',tax:globalThis.__room.tax});"),
  "@/lib/events/currencies": js("export const eventCurrency=(e)=>e.currency;"),
  "@/lib/guest_emails/runner": js("export const guestBaseUrl=()=>'https://events.test';"),
  "@/lib/memberships/checkout": js("export const findMembershipSession=async(id)=>globalThis.__room.sessions[id]||null;"),
  "@/lib/pay/open_checkout": js("export const openCheckout=async(o)=>{const w=globalThis.__room;if(w.stripeDown)throw new Error('Stripe is down');w.opened.push(o);return 'https://pay.test/1';};"),
  "@/lib/pay/server": js("export const saleChannel=async()=>globalThis.__room.sale;export const projectCurrency=async()=>'usd';export const projectPayments=async()=>({});export const confirmChannel=async()=>true;export const stripeForChannel=(c)=>({stripe:globalThis.__room.stripe,options:{stripeAccount:c.stripeAccount}});"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__room.db;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { finishRoomPurchases, noteRoomDispute, noteRoomRefund, purchaseCheck, refundRoomPurchase, roomPurchaseStatus, settleRoomPurchase, startRoomPurchase } = await import("./room_sales_server.js");

const ID = "00000000-0000-4000-8000-000000000001";
const channel = { kind: "connected", stripeAccount: "acct_1" };
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const ahead = (minutes) => ago(-minutes);

function table(w) {
  const tests = [];
  let change = null;
  let adding = null;
  let removing = false;
  const only = (check) => (tests.push(check), q);
  const q = {
    select: () => q, order: () => q, limit: () => q, not: () => q,
    insert: (values) => ((adding = values), q),
    update: (values) => ((change = values), q),
    delete: () => ((removing = true), q),
    eq: (k, v) => only((r) => r[k] === v),
    is: (k, v) => only((r) => (r[k] ?? null) === v),
    in: (k, list) => only((r) => list.includes(r[k])),
    gte: (k, v) => only((r) => r[k] >= v),
    lte: (k, v) => only((r) => r[k] <= v),
    then: (done, fail) => Promise.resolve().then(() => {
      if (adding) {
        const row = { id: ID, status: "open", stripe_payment_intent_id: null, refunded_minor: 0, refunded_at: null, told_at: null, created_at: ago(0), updated_at: ago(0), ...adding };
        w.purchases.push(row);
        return { data: [{ ...row }], error: null };
      }
      const found = w.purchases.filter((r) => tests.every((t) => t(r)));
      if (change) found.forEach((r) => Object.assign(r, change));
      if (removing) w.purchases = w.purchases.filter((r) => !found.includes(r));
      return { data: found.map((r) => ({ ...r })), error: null };
    }).then(done, fail),
  };
  return q;
}

// What 20270102180000 answers, without its locks.
function answer(w, name, a) {
  if (name === "book_room_purchase") {
    const o = w.purchases.find((r) => r.id === a.p_purchase);
    if (!o) return "missing";
    if (o.stripe_payment_intent_id) return o.stripe_payment_intent_id !== a.p_intent ? "other" : o.status === "returned" ? "returned" : "already";
    const fits = w.onOffer && a.p_amount_minor === o.amount_minor && a.p_currency === o.currency;
    Object.assign(o, { stripe_payment_intent_id: a.p_intent, stripe_account: a.p_account, channel: a.p_channel, status: fits ? "paid" : "returned", expires_at: fits && o.kind === "rent" ? ahead(o.rent_days * 1440) : null });
    return fits ? "booked" : "returned";
  }
  const o = w.purchases.find((r) => r.stripe_payment_intent_id === a.p_intent);
  if (!o) return null;
  if (o.status !== "paid" || a.p_refunded_minor <= o.refunded_minor) return "unchanged";
  o.refunded_minor = a.p_refunded_minor;
  if (a.p_refunded_minor < o.amount_minor) return "part";
  o.status = "refunded";
  return "ended";
}

const bought = (extra = {}) => ({
  id: ID, project_id: "p1", event_id: "e1", record_id: "r1", item_name: "Keynote", item_kind: "recording", buyer_email: "ada@buyer.test", buyer_name: "Ada", kind: "buy", rent_days: null, amount_minor: 1200, tax_minor: 0, currency: "eur",
  status: "open", expires_at: null, stripe_payment_intent_id: null, stripe_account: null, channel: null, refunded_minor: 0, refunded_at: null, told_at: null, created_at: ago(20), updated_at: ago(10), ...extra,
});

function world(extra = {}) {
  const w = {
    onOffer: true, refundedInStripe: 0, refundFails: false, mailDown: false, stripeDown: false, blocked: [], tax: null, sessions: {},
    refunds: [], opened: [], mails: new Map(), purchases: [bought()], sale: { channel },
    event: { id: "e1", project_id: "p1", name: "Expo", timezone: "Europe/London" }, record: { id: "r1", starts_at: null },
    ...extra,
  };
  // The email service drops a second message with the same key.
  w.mail = async (m) => {
    if (w.mailDown) return { ok: false, error: "down" };
    if (!w.mails.has(m.idempotencyKey)) w.mails.set(m.idempotencyKey, m);
    return { ok: true };
  };
  w.stripe = {
    refunds: {
      create: async (body, options) => {
        if (w.refundFails) throw new Error("Stripe is down");
        if (w.refunds.some(([b]) => b.payment_intent === body.payment_intent)) throw Object.assign(new Error("already"), { code: "charge_already_refunded" });
        w.refunds.push([body, options]);
        return { status: "succeeded" };
      },
    },
    paymentIntents: { retrieve: async () => ({ latest_charge: { amount_refunded: w.refundedInStripe } }) },
  };
  w.db = { from: () => table(w), rpc: async (name, a) => ({ data: answer(w, name, a), error: null }) };
  globalThis.__room = w;
  return w;
}

const session = (extra = {}) => ({ id: "cs_1", payment_intent: "pi_1", payment_status: "paid", amount_total: 1200, currency: "eur", metadata: { kind: "room_purchase", roomPurchaseId: ID }, ...extra });
const settle = (extra = {}, confirm = async () => true) => settleRoomPurchase(session(extra), { channel, confirm, base: "https://events.test" });
const mails = (w) => [...w.mails.values()];
const film = (access) => ({ id: "r1", project_id: "p1", module: "recording", name: "Keynote", status: "Published", config: { eventIds: ["e1"], videoUrl: "https://youtu.be/x", access } });
const start = (w, change = {}, { emails = ["ada@buyer.test"], need = "buy", full = false, access } = {}) =>
  startRoomPurchase({
    visitor: { sb: w.db, event: w.event, emails, email: emails[0] || "", name: "Ada" },
    found: { item: film(access || { free: false, purchase: { enabled: true, price: 12 }, rental: { enabled: true, price: 4, days: 3 } }), state: { open: true, source: "https://youtu.be/x" }, need, full },
    kind: "buy", shown: 1200, baseUrl: "https://events.test", ...change,
  });

test("the buyer pays the saved price, into the organizer's own account", async () => {
  let w = world({ purchases: [] });
  assert.deepEqual(await start(w), { url: "https://pay.test/1" });
  const [o] = w.opened;
  assert.deepEqual([o.channel, o.projectId, o.currency, o.email, o.items, o.metadata], [channel, "p1", "eur", "ada@buyer.test", [{ name: "Keynote", amount: 1200, quantity: 1 }], { kind: "room_purchase", roomPurchaseId: ID, eventId: "e1" }]);
  const [row] = w.purchases;
  assert.deepEqual([row.amount_minor, row.kind, row.rent_days, row.buyer_email, row.status], [1200, "buy", null, "ada@buyer.test", "open"]);
  w = world({ purchases: [], tax: { inclusive: false, rates: [{ id: "v", name: "VAT", percent: 25, tickets: true }] } });
  await start(w, { kind: "rent", shown: 500 });
  assert.deepEqual(w.opened[0].items.map((i) => [i.name, i.amount]), [["Keynote, rented for 3 days", 400], ["VAT (25%)", 100]]);
  assert.deepEqual([w.purchases[0].amount_minor, w.purchases[0].tax_minor, w.purchases[0].rent_days], [500, 100, 3]);
});

test("a price the browser made up, or that changed since, never reaches Stripe", async () => {
  const w = world({ purchases: [] });
  for (const shown of [1, 0, undefined, 1201]) assert.equal((await start(w, { shown })).status, 409);
  assert.deepEqual([w.opened.length, w.purchases.length], [0, 0]);
});

test("signed out, blocked, already in, not for sale, full and no account are all refused", async () => {
  const w = world({ purchases: [], blocked: ["bad@buyer.test"] });
  assert.equal((await start(w, {}, { emails: [] })).status, 401);
  assert.equal((await start(w, {}, { emails: ["ok@buyer.test", "bad@buyer.test"] })).status, 403);
  assert.equal((await start(w, {}, { need: "" })).status, 409);
  assert.equal((await start(w, {}, { need: "register" })).status, 409);
  assert.equal((await start(w, {}, { need: "members" })).status, 409);
  assert.equal((await start(w, {}, { full: true })).status, 409);
  assert.equal((await start(w, { kind: "rent", shown: 400 }, { access: { free: false, purchase: { enabled: true, price: 12 } } })).status, 409);
  w.sale = { error: "Not yet", status: 409 };
  assert.equal((await start(w)).error, "Not yet");
  assert.deepEqual([w.opened.length, w.purchases.length], [0, 0]);
});

test("nothing is left behind when Stripe can't open its page", async () => {
  const w = world({ purchases: [], stripeDown: true });
  await assert.rejects(start(w), /Stripe is down/);
  assert.equal(w.purchases.length, 0);
});

test("both webhooks and the return page together book it once and send one receipt", async () => {
  const w = world();
  assert.deepEqual(await settle(), { booked: true });
  assert.deepEqual(await settle(), { already: true });
  assert.deepEqual(await settle(), { already: true });
  assert.equal(w.purchases[0].status, "paid");
  assert.equal(mails(w).length, 1);
  assert.match(mails(w)[0].subject, /receipt/);
  assert.equal(mails(w)[0].to, "ada@buyer.test");
  assert.equal(w.refunds.length, 0);
});

test("a payment that isn't confirmed or belongs to nothing books nothing", async () => {
  const w = world();
  assert.equal(await settle({}, async () => false), null);
  assert.equal(await settle({ metadata: { kind: "room_purchase", roomPurchaseId: "00000000-0000-4000-8000-000000000009" } }), null);
  assert.equal(await settle({ metadata: { kind: "room_purchase" } }), null);
  assert.equal(w.purchases[0].status, "open");
});

test("money that can't be used goes back once, and is tried again when Stripe refuses", async () => {
  const w = world({ onOffer: false, refundFails: true });
  await assert.rejects(settle(), /Stripe is down/);
  assert.equal(mails(w).length, 0);
  w.refundFails = false;
  assert.deepEqual(await settle(), { returned: true });
  assert.deepEqual(await settle(), { returned: true });
  assert.deepEqual(w.refunds.map(([b, o]) => [b.payment_intent, o.stripeAccount]), [["pi_1", "acct_1"]]);
  assert.match(mails(w)[0].subject, /sent back/);
  assert.equal(mails(w).length, 1);
  const wrong = world();
  assert.deepEqual(await settle({ amount_total: 100 }), { returned: true });
  assert.equal(wrong.purchases[0].status, "returned");
});

test("a second payment for the same purchase goes back and the first stays", async () => {
  const w = world();
  await settle();
  assert.deepEqual(await settle({ id: "cs_2", payment_intent: "pi_2" }), { returned: true });
  assert.deepEqual(w.refunds.map(([b]) => b.payment_intent), ["pi_2"]);
  assert.equal(w.purchases[0].status, "paid");
});

test("a refund closes the room, wherever it was made, and part of one doesn't", async () => {
  let w = world();
  await settle();
  const open = async () => Boolean((await purchaseCheck(w.db, "p1", ["ada@buyer.test"]))({ id: "r1" }));
  assert.equal(await open(), true);
  assert.equal(await noteRoomRefund("pi_1", 200), true);
  assert.equal(await open(), true);
  assert.equal(await noteRoomRefund("pi_1", 1200), true);
  assert.equal(await noteRoomRefund("pi_1", 1200), false);
  assert.equal(await open(), false);
  assert.equal(await noteRoomRefund("pi_unknown", 1200), false);
  assert.equal(mails(w).filter((m) => /refunded/.test(m.subject)).length, 1);

  w = world();
  await settle();
  assert.deepEqual(await refundRoomPurchase(ID), { refunded: true });
  assert.equal(await open(), false);
  assert.equal((await refundRoomPurchase(ID)).status, 409);
  assert.equal(w.refunds.length, 1);

  // Refunded in Stripe before the payment message got here.
  w = world({ refundedInStripe: 1200 });
  assert.deepEqual(await settle(), { refunded: true });
  assert.equal(await open(), false);
  assert.ok(!mails(w).some((m) => /receipt/.test(m.subject)));
});

test("a refund Stripe refuses leaves the access alone", async () => {
  const w = world();
  await settle();
  w.refundFails = true;
  assert.equal((await refundRoomPurchase(ID)).status, 502);
  assert.equal(w.purchases[0].status, "paid");
});

test("a dispute only ends the access once it's lost", async () => {
  const w = world();
  await settle();
  assert.equal(await noteRoomDispute({ id: "d", payment_intent: "pi_1", status: "needs_response", amount: 1200 }), true);
  assert.equal(w.purchases[0].status, "paid");
  await noteRoomDispute({ id: "d", payment_intent: "pi_1", status: "lost", amount: 1200 });
  assert.equal(w.purchases[0].status, "refunded");
  assert.equal(await noteRoomDispute({ id: "d", payment_intent: "pi_x", status: "lost", amount: 1200 }), false);
});

test("coming back from paying finishes the purchase, for its own buyer only", async () => {
  const w = world({ sessions: { cs_1: { session: session(), channel } } });
  const as = (email) => ({ sb: w.db, emails: [email] });
  assert.equal((await roomPurchaseStatus(as("other@buyer.test"), { id: ID, sessionId: "cs_1" }, "https://events.test")).status, 404);
  assert.equal(w.purchases[0].status, "open");
  assert.equal((await roomPurchaseStatus(as("ada@buyer.test"), { id: ID, sessionId: "cs_9" }, "https://events.test")).status, "waiting");
  const done = await roomPurchaseStatus(as("ada@buyer.test"), { id: ID, sessionId: "cs_1" }, "https://events.test");
  assert.deepEqual([done.status, done.roomId], ["done", "r1"]);
  // Somebody else's paid session can't finish this purchase.
  const fresh = world({ sessions: { cs_1: { session: session({ metadata: { kind: "room_purchase", roomPurchaseId: "x" } }), channel } } });
  assert.equal((await roomPurchaseStatus({ sb: fresh.db, emails: ["ada@buyer.test"] }, { id: ID, sessionId: "cs_1" }, "")).status, "waiting");
});

test("the background job sends the receipt that failed and forgets old unpaid checkouts", async () => {
  const w = world({ mailDown: true });
  await settle();
  assert.equal(w.purchases[0].told_at, null);
  w.mailDown = false;
  w.purchases[0].updated_at = ago(5);
  w.purchases.push(bought({ id: "old", created_at: ago(40 * 1440) }), bought({ id: "new" }));
  assert.deepEqual(await finishRoomPurchases(), { finished: 1, failed: 0 });
  assert.equal(mails(w).length, 1);
  assert.deepEqual(w.purchases.map((p) => p.id), [ID, "new"]);
});
