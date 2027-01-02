import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// The real limits over a counter kept in memory. Only the database and the staff role lookup are stand-ins.
const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__limits.sb;"),
  "@/lib/portal/session": js("export const SESSION_COOKIE='s';export const verifyPassword=(given,hash)=>given===hash;export const randomToken=()=>({token:'t',tokenHash:'h'});export const sessionCookieOptions=()=>({});export const wantsTokenInBody=async()=>false;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier === "next/server" ? "next/server.js" : specifier, context);
  },
});
const { callerKey, limitReached, underLimit } = await import("./public_limit.js");
const { checkStaffCode } = await import("../checkin/staff_code_check.js");
const { POST: signIn } = await import("../../app/api/portal/login/route.js");

let counts, state;
beforeEach(() => {
  counts = new Map();
  state = globalThis.__limits = { unread: false, asked: 0 };
  const failed = { data: null, error: { message: "offline" } };
  state.sb = {
    rpc: async (name, args) => {
      if (name === "checkin_validate_code") return (state.asked += 1), { data: args.p_code === "right" ? { type: "staff" } : null, error: null };
      if (state.unread) return failed;
      const row = counts.get(args.p_key) || { hits: 0, window_start: new Date().toISOString() };
      counts.set(args.p_key, { ...row, hits: row.hits + 1 });
      return { data: row.hits + 1 <= args.p_limit, error: null };
    },
    from: (table) => {
      const q = { select: () => q, insert: async () => ({ error: null }), eq: (_, value) => ((q.key = value), q) };
      q.maybeSingle = async () => {
        if (table === "portal_members") return { data: q.key === "ana@example.test" ? { id: "m1", password_hash: "secret" } : null, error: null };
        return state.unread ? failed : { data: counts.get(q.key) || null, error: null };
      };
      return q;
    },
  };
});
const from = (address, headers = {}) => new Request("https://events.test/x", { headers: { "cf-connecting-ip": address, ...headers } });

test("a visitor is known by their own address, not the proxy's", () => {
  assert.equal(callerKey(from("10.0.0.1", { "x-forwarded-for": "172.16.0.9" })), "10.0.0.1");
  assert.equal(callerKey(new Request("https://events.test/x", { headers: { "x-forwarded-for": "10.0.0.2, 172.16.0.9" } })), "10.0.0.2");
});

test("a limit refuses when it can't be read", async () => {
  state.unread = true;
  assert.equal(await underLimit(state.sb, "k", 5, 60), false);
  assert.equal(await limitReached(state.sb, "k", 5, 60), true);
});

test("a limit that ran out opens again when its window has passed", async () => {
  counts.set("k", { hits: 9, window_start: new Date(Date.now() - 61_000).toISOString() });
  assert.equal(await limitReached(state.sb, "k", 5, 60), false);
  assert.equal(await limitReached(state.sb, "k", 5, 120), true);
});

test("wrong staff codes stop after thirty, for that network and event only", async () => {
  const check = (code, address = "10.0.0.1", eventId = "e1") => checkStaffCode(state.sb, from(address), { eventId, code });
  for (let i = 0; i < 30; i += 1) assert.deepEqual(await check("wrong"), { role: null });
  const asked = state.asked;
  assert.deepEqual(await check("right"), { busy: true });
  assert.equal(state.asked, asked);
  assert.equal((await check("right", "10.0.0.2")).role.type, "staff");
  assert.equal((await check("right", "10.0.0.1", "e2")).role.type, "staff");
});

test("a right staff code never counts towards the limit", async () => {
  for (let i = 0; i < 100; i += 1) assert.equal((await checkStaffCode(state.sb, from("10.0.0.1"), { eventId: "e1", code: "right" })).role.type, "staff");
});

test("signing in stops after ten wrong passwords for one address", async () => {
  const body = (password, email = "ana@example.test") => new Request("https://events.test/x", { method: "POST", headers: { "cf-connecting-ip": "10.0.0.1" }, body: JSON.stringify({ email, password }) });
  for (let i = 0; i < 10; i += 1) assert.equal((await signIn(body("nope"))).status, 401);
  assert.equal((await signIn(body("secret"))).status, 429);
  assert.equal((await signIn(body("nope", "bo@example.test"))).status, 401);
});
