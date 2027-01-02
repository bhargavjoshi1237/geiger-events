import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Someone the organiser blocked can't get in on a ticket that is handed to them either.

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/email/client": js("export const sendSuiteEmail=async(m)=>{globalThis.__t.emails.push(m.to);return {ok:true};};"),
  "@/lib/events/sale_event": js("export const getSaleEvent=async()=>globalThis.__t.event;"),
  "@/lib/net/public_limit": js("export const underLimit=async()=>true;"),
  "@/lib/orders/plans": js("export const buyerPlan=async()=>null;"),
  "@/lib/pay/open_checkout": js("export const openCheckout=async()=>{globalThis.__t.paid=true;return 'https://pay.test';};"),
  "@/lib/pay/return_payment": js("export const returnPayment=async()=>{};"),
  "@/lib/pay/server": js("export const saleChannel=async()=>({channel:{kind:'demo'}});"),
  "@/lib/portal/reads": js("export const getOrderPublic=async()=>null;"),
  "@/lib/portal/session": js("export const randomToken=()=>({token:'tok',tokenHash:'hash-of-tok'});export const sha256=(t)=>`hash-of-${t}`;"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__t.db;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { answerOffer, startTransfer } = await import("./transfers.js");

const ORDER = { id: "o1", event_id: "e1", project_id: "p1", buyer_name: "Ada", buyer_email: "ada@example.test", quantity: 1, total: 20, refunded_total: 0, status: "paid", metadata: {} };
const OFFER = { id: "t1", order_id: "o1", event_id: "e1", project_id: "p1", from_name: "Ada", from_email: "ada@example.test", to_name: "Bob", to_email: "bob_b@example.test", status: "Offered", token_hash: "hash-of-tok", expires_at: "2099-01-01T00:00:00Z" };

// Answers the calls the transfer code makes. `blocked` is the address on a blocked contact.
function world({ blocked = "", offers = [], transferSettings = {}, contactsDown = false } = {}) {
  const t = { emails: [], moved: [], paid: false, offers: offers.map((o) => ({ ...o })) };
  t.event = { id: "e1", name: "Gala", timezone: "UTC", transferSettings: { enabled: true, ...transferSettings } };
  const reply = (table, q) => {
    if (table === "contacts") {
      if (contactsDown) return { data: null, error: { message: "down" } };
      assert.deepEqual([q.eq.project_id, q.eq.blocked, q.is.deleted_at], ["p1", true, null]);
      return { data: blocked && q.or.includes(JSON.stringify(blocked.replace(/_/g, "\\_"))) ? [{ id: "c1" }] : [], error: null };
    }
    if (table === "event_orders") return { data: { ...ORDER }, error: null };
    if (table === "order_installments") return { data: [], error: null };
    if (q.insert) t.offers.push({ id: "t1", ...q.insert });
    const row = t.offers.find((o) => Object.entries(q.eq).every(([k, v]) => o[k] === v) && (!q.in || q.in.includes(o.status)));
    if (row && q.update) Object.assign(row, q.update);
    return { data: q.one ? row || null : row ? [row] : [], error: null };
  };
  t.db = {
    rpc: async (name, args) => {
      t.moved.push([name, args.p_id]);
      return { data: [{ ok: true, new_order_id: "o2" }], error: null };
    },
    from: (table) => {
      const q = { eq: {}, is: {} };
      const chain = {
        select: () => chain, ilike: () => chain, limit: () => chain,
        insert: (row) => ((q.insert = row), chain),
        update: (row) => ((q.update = row), chain),
        eq: (k, v) => ((q.eq[k] = v), chain),
        is: (k, v) => ((q.is[k] = v), chain),
        in: (k, v) => ((q.in = v), chain),
        or: (v) => ((q.or = v), chain),
        single: () => ((q.one = true), chain),
        maybeSingle: () => ((q.one = true), chain),
        then: (ok, no) => Promise.resolve().then(() => reply(table, q)).then(ok, no),
      };
      return chain;
    },
  };
  globalThis.__t = t;
  return t;
}

const start = (over = {}) =>
  startTransfer({ member: { id: "m1", email: "ada@example.test" }, orderId: "o1", toName: "Bob", toEmail: " Bob_B@example.test ", base: "https://x.test", returnUrl: "https://x.test/members", ...over });

test("a ticket can't be offered to someone who is blocked, and no fee is taken", async () => {
  const t = world({ blocked: "bob_b@example.test", transferSettings: { feeType: "flat", feeAmount: 5 } });
  assert.deepEqual(await start(), { error: "This ticket can't be transferred to that person. Contact the organiser.", status: 403 });
  assert.deepEqual([t.offers, t.emails, t.paid], [[], [], false]);
});

test("someone blocked after the offer went out can't accept it, and the ticket stays put", async () => {
  const t = world({ blocked: "bob_b@example.test", offers: [OFFER] });
  const res = await answerOffer({ token: "tok", accept: true, base: "https://x.test" });
  assert.deepEqual(res, { error: "This email address can't take this ticket. Contact the organiser.", status: 403 });
  assert.deepEqual([t.moved, t.offers[0].status], [[], "Offered"]);
});

test("an event where the organiser approves transfers refuses a blocked person at the same point", async () => {
  const t = world({ blocked: "bob_b@example.test", offers: [OFFER], transferSettings: { requireApproval: true } });
  assert.equal((await answerOffer({ token: "tok", accept: true, base: "https://x.test" })).status, 403);
  assert.equal(t.offers[0].status, "Offered");
});

test("someone blocked can still turn an offer down", async () => {
  const t = world({ blocked: "bob_b@example.test", offers: [OFFER] });
  assert.deepEqual(await answerOffer({ token: "tok", accept: false, base: "https://x.test" }), { status: "Declined" });
  assert.equal(t.offers[0].status, "Declined");
});

test("anyone else can be offered a ticket and accept it", async () => {
  const t = world({ blocked: "someone@example.test" });
  assert.deepEqual(await start(), { status: "Offered", emailed: true });
  assert.deepEqual(await answerOffer({ token: "tok", accept: true, base: "https://x.test" }), { status: "Completed" });
  assert.deepEqual(t.moved, [["complete_transfer", "t1"]]);
});

test("nothing moves while the blocked contacts can't be read", async () => {
  const t = world({ contactsDown: true, offers: [OFFER] });
  await assert.rejects(answerOffer({ token: "tok", accept: true, base: "https://x.test" }), /blocked contacts/);
  assert.deepEqual(t.moved, []);
});
