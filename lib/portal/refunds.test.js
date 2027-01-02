import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__refunds.sb;"),
  "@/lib/orders/transfers": js("export const memberOrder=async()=>({event:{name:'Gala'},order:globalThis.__refunds.order});"),
  "@/lib/orders/buyer_terms": js("export const refundTerms=()=>globalThis.__refunds.terms;"),
  "@/lib/orders/refund": js("export const refundOrder=async(...a)=>{globalThis.__refunds.sent.push(a);return{ok:true,refundedAmount:20};};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier === "next/server" ? "next/server.js" : specifier, context);
  },
});
const { fileRefund } = await import("./refunds.js");

let r;
beforeEach(() => {
  r = globalThis.__refunds = {
    order: { id: "o1", event_id: "e1", project_id: "p1", buyer_email: "ana@example.test", total: 20, stripe_session_id: "cs_1", metadata: {} },
    terms: { allowed: true, auto: true, amount: 20 }, sent: [], filed: [], door: [], unread: false,
  };
  r.sb = {
    from: (table) => {
      const answer = () => {
        if (table === "registrations") return { data: [{ id: "g1" }], error: null };
        if (table === "checkin_attendance") return r.unread ? { data: null, error: { message: "offline" } } : { data: r.door, error: null };
        return { data: [], error: null };
      };
      const q = new Proxy({}, {
        get: (_, name) => {
          if (name === "then") return (resolve) => resolve(answer());
          if (name === "insert") return (row) => (r.filed.push(row), q);
          if (name === "single" || name === "maybeSingle") return async () => ({ data: { id: "r1" }, error: null });
          return () => q;
        },
      });
      return q;
    },
  };
});
const ask = () => fileRefund({ email: "ana@example.test", name: "Ana", orderId: "o1", reason: "Ill" });

test("a refund goes out by itself when nobody has used the ticket", async () => {
  await ask();
  assert.equal(r.sent.length, 1);
});

test("after somebody came in, the organizer decides", async () => {
  r.door = [{ id: "a1" }];
  await ask();
  assert.deepEqual([r.sent.length, r.filed.length], [0, 1]);
});

test("when the door can't be read, the organizer decides too", async () => {
  r.unread = true;
  await ask();
  assert.deepEqual([r.sent.length, r.filed.length], [0, 1]);
});
