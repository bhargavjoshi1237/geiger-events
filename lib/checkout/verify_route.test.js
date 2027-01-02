import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "next/server": js("export const after=(f)=>globalThis.__ask.later.push(f);export const NextResponse=Response;"),
  "@/lib/checkout/fulfill": js("export const fulfillPayment=async(name,id,o)=>globalThis.__ask.fulfill(name,id,o);"),
  "@/lib/checkout/payments": js("export const loadPayment=async(name,id,o)=>{globalThis.__ask.closed.push([name,id,o]);};"),
  "@/lib/stripe/server": js("export const isDemoConfigured=()=>true;export const isStripeConfigured=()=>true;"),
  "@/lib/supabase/admin": js("export const adminClient=()=>({from:()=>{const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{from:globalThis.__ask.transferred||null},error:null})};return q;}});"),
  "@/lib/supabase/order_seats": js("export const seatsForOrders=async()=>new Map();"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { GET } = await import("../../app/api/checkout/verify/route.js");

const unpaid = { ok: false, paid: false, error: "not charged" };
let ask;
beforeEach(() => {
  ask = globalThis.__ask = { later: [], closed: [], asked: [], results: {}, fulfill: async (name, id, { closeUnpaid }) => (ask.asked.push([name, id, closeUnpaid]), ask.results[name] || unpaid) };
});
const verify = async (query) => {
  const nextUrl = new URL(`https://t.test/x?${new URLSearchParams({ session_id: "cs_1", pay: "acct_1", ...query })}`);
  const answer = await (await GET({ nextUrl })).json();
  for (const work of ask.later.splice(0)) await work();
  return answer;
};

test("once one payment for an order goes through, the one beside it is closed", async () => {
  ask.results.acct_1 = { ok: true, orderId: "o1" };
  assert.equal((await verify({ instead: "paypal:p1" })).orderId, "o1");
  assert.deepEqual(ask.closed, [["paypal", "p1", { closeUnpaid: true }]]);
  assert.equal(ask.asked.length, 1);
});

test("a buyer whose card payment wasn't made hears about the PayPal one that was", async () => {
  ask.results.paypal = { ok: true, orderId: "o2" };
  const answer = await verify({ instead: "paypal:p1" });
  assert.deepEqual([answer.ok, answer.orderId, answer.used], [true, "o2", { sessionId: "p1", pay: "paypal" }]);
  assert.deepEqual(ask.asked, [["acct_1", "cs_1", true], ["paypal", "p1", true]]);
});

test("neither payment made: both are closed, unless the buyer is still in the form", async () => {
  assert.deepEqual(await verify({ instead: "paypal:p1" }), unpaid);
  await verify({ instead: "paypal:p1", keep: "1" });
  assert.deepEqual(ask.asked.map(([, , close]) => close), [true, true, false, false]);
});

test("an order that was transferred away isn't shown to the person who bought it", async () => {
  ask.results.acct_1 = { ok: true, orderId: "o1" };
  ask.transferred = "o0";
  const answer = await verify({});
  assert.deepEqual([answer.ok, answer.orderId], [false, undefined]);
  assert.match(answer.error, /transferred/);
});

test("while the first payment is unclear nothing is said about the other", async () => {
  ask.results.acct_1 = { ok: false, retry: true, error: "check again" };
  assert.equal((await verify({ instead: "paypal:p1" })).retry, true);
  assert.equal(ask.asked.length, 1);
});
