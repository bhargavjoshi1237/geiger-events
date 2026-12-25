import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// The money side of selling a sponsorship. Who gets the spot is decided in the database and checked by the SQL script; here it answers from a small copy.

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/email/client": js("export const sendSuiteEmail=async(m)=>globalThis.__sale.mail(m);"),
  "@/lib/events/page_access/server": js("export const eventGate=async()=>globalThis.__sale.gate;"),
  "@/lib/guest_emails/runner": js("export const guestBaseUrl=()=>'https://events.test';"),
  "@/lib/net/return_url": js("export const ownBaseUrl=()=>'https://events.test';"),
  "@/lib/notifications/server": js("const t=(k)=>async(m)=>{globalThis.__sale.team.push([k,m]);};export const notifySponsorPaid=t('paid');export const notifySponsorRefundDue=t('refund due');export const notifySponsorDisputed=t('disputed');"),
  "@/lib/pay/open_checkout": js("export const openCheckout=async(o)=>{const w=globalThis.__sale;if(w.stripeDown)throw new Error('Stripe is down');w.opened.push(o);return 'https://pay.test/1';};"),
  "@/lib/pay/server": js("export const saleChannel=async()=>globalThis.__sale.sale;export const stripeForChannel=(c)=>({stripe:globalThis.__sale.stripe,options:{stripeAccount:c.stripeAccount}});"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__sale.db;"),
};
const beside = {
  "./db.js": js("export const rows=async(q,l)=>{const {data,error}=await q;if(error)throw new Error(l+': '+error.message);return data??[];};export const eventById=async()=>globalThis.__sale.event;export const recordById=async(sb,id)=>({id});"),
  "./links.js": js("export const ensureLink=async()=>({id:'l1'});export const isId=(v)=>/^[0-9a-f-]{36}$/.test(v||'');export const linkPath=()=>'/e/partner/token';export const markSent=async()=>null;"),
  "./mail.js": js("export const eventFacts=()=>'';export const organizerName=async()=>'Ada Events';export const p=(t)=>`<p>${t}</p>`;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (Object.hasOwn(beside, specifier) && context.parentURL?.endsWith("/sponsorship_server.js")) return { url: beside[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { finishSponsorships, noteSponsorDispute, noteSponsorRefund, refundSponsorship, settleSponsorship, startSponsorship } = await import("./sponsorship_server.js");

const ID = "00000000-0000-4000-8000-000000000001";
const channel = { kind: "connected", stripeAccount: "acct_1" };
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

function table(w) {
  const tests = [];
  let change = null;
  const only = (check) => (tests.push(check), q);
  const q = {
    select: () => q, order: () => q, limit: () => q,
    update: (values) => ((change = values), q),
    eq: (k, v) => only((r) => r[k] === v),
    is: (k, v) => only((r) => (r[k] ?? null) === v),
    in: (k, list) => only((r) => list.includes(r[k])),
    gte: (k, v) => only((r) => r[k] >= v),
    lte: (k, v) => only((r) => r[k] <= v),
    then: (done, fail) => Promise.resolve().then(() => {
      const found = w.orders.filter((r) => tests.every((t) => t(r)));
      if (change) found.forEach((r) => Object.assign(r, change));
      return { data: found.map((r) => ({ ...r })), error: null };
    }).then(done, fail),
  };
  return q;
}

// What 20261224050011 answers, without its locks.
function answer(w, name, a) {
  if (name === "hold_sponsorship") return w.hold;
  if (name === "book_sponsorship") {
    const o = w.orders.find((r) => r.id === a.p_order);
    if (!o) return "missing";
    if (o.stripe_payment_intent_id) return o.stripe_payment_intent_id !== a.p_intent ? "other" : o.status === "returned" ? "full" : "already";
    const fits = w.room && a.p_amount_minor === o.amount_minor;
    Object.assign(o, { stripe_payment_intent_id: a.p_intent, stripe_account: a.p_account, channel: a.p_channel, status: fits ? "paid" : "returned", sponsor_id: fits ? "s1" : null });
    return fits ? "booked" : "full";
  }
  const o = w.orders.find((r) => r.stripe_payment_intent_id === a.p_intent);
  if (!o) return null;
  if (o.status !== "paid" || a.p_refunded_minor <= o.refunded_minor) return "unchanged";
  o.refunded_minor = a.p_refunded_minor;
  if (a.p_refunded_minor < o.amount_minor) return "part";
  o.status = "refunded";
  return "freed";
}

function world({ order = {}, ...rest } = {}) {
  const w = {
    room: true, refundedInStripe: 0, refundFails: false, mailDown: false, stripeDown: false,
    team: [], refunds: [], opened: [], asked: [], mails: new Map(),
    event: { id: "e1", project_id: "p1", name: "Expo", metadata: { sponsorshipPage: { enabled: true, sellOnline: true } } },
    gate: { found: true, open: true, draft: false, via: "public" },
    sale: { channel },
    hold: { id: ID, name: "Gold", amount: 150000, currency: "usd" },
    orders: [{
      id: ID, project_id: "p1", event_id: "e1", spot_name: "Gold", amount_minor: 150000, currency: "usd", company: "Acme", contact_name: "Ada", email: "ada@acme.test", status: "held",
      stripe_payment_intent_id: null, stripe_account: null, channel: null, refunded_minor: 0, sponsor_id: null, refunded_at: null, told_at: null, created_at: ago(20), updated_at: ago(10), ...order,
    }],
    ...rest,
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
  w.db = { from: () => table(w), rpc: async (name, a) => (w.asked.push([name, a]), { data: answer(w, name, a), error: null }) };
  globalThis.__sale = w;
  return w;
}

const paid = (extra = {}, confirm = async () => true) =>
  settleSponsorship({ id: "cs_1", payment_intent: "pi_1", amount_total: 150000, currency: "usd", metadata: { kind: "sponsorship", sponsorshipId: ID }, ...extra }, { channel, confirm, base: "https://events.test" });
const mails = (w) => [...w.mails.values()];
const buyer = { spotId: "gold", values: { company: "Acme", contactName: "Ada", email: "ada@acme.test" }, amount: 1, price: 1, currency: "jpy" };

test("the amount to pay is the one the database held, whatever the browser sends", async () => {
  const w = world();
  assert.deepEqual(await startSponsorship(w.db, {}, "e1", buyer), { url: "https://pay.test/1", id: ID });
  const [name, args] = w.asked[0];
  assert.equal(name, "hold_sponsorship");
  assert.deepEqual([args.p_event, args.p_spot, "amount" in args.p_buyer, "price" in args.p_buyer], ["e1", "gold", false, false]);
  const [o] = w.opened;
  assert.deepEqual([o.items[0].amount, o.currency, o.projectId, o.metadata], [150000, "usd", "p1", { kind: "sponsorship", sponsorshipId: ID, eventId: "e1" }]);
  const minutes = (o.expiresAt.getTime() - Date.now()) / 60_000;
  assert.ok(minutes > 30 && minutes < 35);
});

test("a spot that's gone, a page that's off and an account that can't take money never reach Stripe", async () => {
  let w = world({ hold: { error: "taken" } });
  assert.equal((await startSponsorship(w.db, {}, "e1", buyer)).status, 409);
  w = world({ event: { id: "e1", project_id: "p1", name: "Expo", metadata: { sponsorshipPage: { enabled: true } } } });
  assert.equal((await startSponsorship(w.db, {}, "e1", buyer)).status, 404);
  assert.equal(w.asked.length, 0);
  w = world({ sale: { error: "Not yet", status: 409 } });
  assert.equal((await startSponsorship(w.db, {}, "e1", buyer)).error, "Not yet");
  assert.equal(w.asked.length, 0);
  w = world({ gate: { found: true, open: false, via: "public" } });
  assert.equal((await startSponsorship(w.db, {}, "e1", buyer)).status, 404);
  assert.equal(w.opened.length, 0);
});

test("when Stripe can't open its page the spot is free again at once", async () => {
  const w = world({ stripeDown: true });
  await assert.rejects(startSponsorship(w.db, {}, "e1", buyer), /Stripe is down/);
  assert.ok(Date.parse(w.orders[0].held_until) <= Date.now());
});

test("a payment makes one sponsor, one email and one notice, however often Stripe says so", async () => {
  const w = world();
  assert.deepEqual(await paid(), { booked: true });
  assert.deepEqual(await paid(), { already: true });
  assert.deepEqual([w.orders[0].status, w.refunds.length], ["paid", 0]);
  assert.deepEqual(w.team.map(([kind]) => kind), ["paid"]);
  assert.equal(mails(w).length, 1);
  assert.deepEqual([mails(w)[0].to, mails(w)[0].subject], ["ada@acme.test", "You're sponsoring Expo"]);
  assert.match(mails(w)[0].html, /\$1,500/);
  assert.match(mails(w)[0].html, /https:\/\/events\.test\/e\/partner\/token/);
});

test("a payment that finds no room is refunded once, on the account that took it, and the company is told", async () => {
  const w = world({ room: false });
  assert.deepEqual(await paid(), { returned: true });
  assert.deepEqual(await paid(), { returned: true });
  assert.equal(w.refunds.length, 1);
  assert.deepEqual([w.refunds[0][0].payment_intent, w.refunds[0][1].stripeAccount], ["pi_1", "acct_1"]);
  assert.equal(mails(w).length, 1);
  assert.match(mails(w)[0].subject, /wasn't booked/);
  assert.deepEqual([w.orders[0].status, w.orders[0].refunded_minor, Boolean(w.orders[0].told_at), w.team.length], ["returned", 150000, true, 0]);
});

test("a refund Stripe won't make is never called done: the team hears, and the next try finishes it", async () => {
  const w = world({ room: false, refundFails: true });
  await assert.rejects(paid(), /Stripe is down/);
  assert.deepEqual([w.team[0][0], w.team[0][1].paymentId, mails(w).length, w.orders[0].refunded_at], ["refund due", "pi_1", 0, null]);
  w.refundFails = false;
  assert.deepEqual(await finishSponsorships(), { finished: 1, failed: 0 });
  assert.deepEqual([w.refunds.length, mails(w).length], [1, 1]);
  assert.deepEqual(await finishSponsorships(), { finished: 0, failed: 0 });
});

test("a second payment for the same order goes back and leaves the first alone", async () => {
  const w = world();
  await paid();
  assert.deepEqual(await paid({ id: "cs_2", payment_intent: "pi_2" }), { returned: true });
  assert.deepEqual([w.refunds.length, w.refunds[0][0].payment_intent], [1, "pi_2"]);
  assert.deepEqual([w.orders[0].status, w.orders[0].stripe_payment_intent_id, mails(w).length], ["paid", "pi_1", 1]);
});

test("a payment from the wrong account, or for no order, does nothing", async () => {
  const w = world();
  assert.equal(await paid({}, async () => false), null);
  assert.equal(await paid({ metadata: { sponsorshipId: "nope" } }), null);
  assert.deepEqual([w.asked.length, w.refunds.length, w.orders[0].status], [0, 0, "held"]);
});

test("money already refunded in Stripe never becomes a sponsor", async () => {
  const w = world({ refundedInStripe: 150000 });
  assert.deepEqual(await paid(), { refunded: true });
  assert.deepEqual([w.orders[0].status, w.team.length], ["refunded", 0]);
  assert.deepEqual(mails(w).map((m) => m.subject), ["Your sponsorship of Expo was refunded"]);
});

test("an email that couldn't leave is sent by the background job, once", async () => {
  const w = world({ mailDown: true });
  await paid();
  assert.equal(w.orders[0].told_at, null);
  w.mailDown = false;
  assert.deepEqual(await finishSponsorships(), { finished: 1, failed: 0 });
  assert.deepEqual(await finishSponsorships(), { finished: 0, failed: 0 });
  assert.equal(mails(w).length, 1);
});

const sold = { status: "paid", stripe_payment_intent_id: "pi_1", stripe_account: "acct_1", channel: "connected", sponsor_id: "s1", told_at: ago(5) };

test("a refund made in Stripe frees the spot and tells the sponsor once; a part refund does neither", async () => {
  const w = world({ order: sold });
  assert.equal(await noteSponsorRefund("pi_1", 50000), true);
  assert.deepEqual([w.orders[0].status, mails(w).length], ["paid", 0]);
  assert.equal(await noteSponsorRefund("pi_1", 150000), true);
  assert.equal(await noteSponsorRefund("pi_1", 150000), false);
  assert.deepEqual([w.orders[0].status, mails(w).length], ["refunded", 1]);
  assert.equal(await noteSponsorRefund("pi_other", 100), false);
});

test("the Refund button sends the money back before it frees the spot", async () => {
  const w = world({ order: sold, refundFails: true });
  assert.equal((await refundSponsorship(ID)).status, 502);
  assert.equal(w.orders[0].status, "paid");
  w.refundFails = false;
  assert.deepEqual(await refundSponsorship(ID), { refunded: true });
  assert.deepEqual([w.orders[0].status, w.refunds.length], ["refunded", 1]);
  assert.equal((await refundSponsorship(ID)).status, 409);
  assert.equal(w.refunds.length, 1);
});

test("a dispute is reported; only losing the whole payment frees the spot", async () => {
  const w = world({ order: sold });
  assert.equal(await noteSponsorDispute({ id: "dp_1", payment_intent: "pi_1", amount: 150000, status: "needs_response" }), true);
  assert.equal(await noteSponsorDispute({ id: "dp_1", payment_intent: "pi_1", amount: 100, status: "lost" }), true);
  assert.equal(w.orders[0].status, "paid");
  assert.equal(await noteSponsorDispute({ id: "dp_1", payment_intent: "pi_1", amount: 150000, status: "lost" }), true);
  assert.equal(w.orders[0].status, "refunded");
  assert.deepEqual(w.team.map(([, m]) => m.status), ["Needs response", "Lost", "Lost"]);
  assert.equal(await noteSponsorDispute({ id: "dp_2", payment_intent: "pi_ticket", amount: 1, status: "lost" }), false);
});
