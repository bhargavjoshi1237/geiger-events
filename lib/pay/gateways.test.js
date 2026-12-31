import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/pay/server": js("const g=()=>globalThis.__desk;export const sessionClient=async()=>g().session;export const projectPayments=async()=>g().settings;export const saveProjectPayments=async(...a)=>{g().saved.push(a);};export const pay={get configured(){return g().stripe!==undefined;},accounts:{summary:async()=>({status:g().stripe})},gateway:(id)=>g().service(id)};"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const { finishConnect, gatewaySummaries } = await import("./gateways.js");
const { payUrl } = await import("./urls.js");

const BACK = "https://tickets.test/events/project/p1?tab=Payments";
const context = { projectId: "p1", userId: "u1" };
let desk;
beforeEach(() => {
  desk = globalThis.__desk = {
    session: {},
    stripe: "not_connected",
    settings: { demoMode: false, cardProvider: "stripe", paypal: false },
    saved: [],
    seen: null,
    answer: () => ({ returnUrl: BACK, context, account: { status: "active" } }),
    service: () => ({
      configured: desk.configured ?? true,
      accounts: {
        finish: async (input) => ((desk.seen = input), desk.answer()),
        summary: async () => desk.account,
        refresh: async () => desk.fresh(),
      },
    }),
  };
});
const finish = (provider, query = "code=c&state=s") => finishConnect(new Request(`https://tickets.test/cb?${query}`), provider);
const backWith = (extra) => `${BACK}&${extra}`;

test("connecting Square takes over the cards only while Stripe can't", async () => {
  assert.equal(await finish("square"), backWith("connected=square"));
  assert.deepEqual(desk.seen.params, { code: "c", state: "s" });
  assert.equal(desk.seen.redirectUri, "https://tickets.test/api/pay/callback/square");
  assert.deepEqual(desk.saved, [["p1", { cardProvider: "square" }, "u1"]]);

  desk.saved = [];
  desk.stripe = "active";
  await finish("square");
  assert.deepEqual(desk.saved, [], "a project that already sells through Stripe keeps doing so until its owner switches");
});

test("connecting PayPal offers it on the project it was connected from", async () => {
  assert.equal(await finish("paypal"), backWith("connected=paypal"));
  assert.deepEqual(desk.saved, [["p1", { paypal: true }, "u1"]]);
});

test("turning it down or running into trouble goes back to the page and changes nothing", async (t) => {
  t.mock.method(console, "error", () => {});
  desk.answer = () => ({ returnUrl: BACK, context, denied: true });
  assert.equal(await finish("square"), backWith("connected=square&connect_error=denied"));
  desk.answer = () => { throw Object.assign(new Error("Only owners can"), { code: "forbidden", status: 403, returnUrl: BACK }); };
  assert.equal(await finish("square"), backWith("connected=square&connect_error=forbidden"));
  assert.deepEqual(desk.saved, []);
});

test("an account is still connected when its first use couldn't be saved", async (t) => {
  t.mock.method(console, "error", () => {});
  Object.defineProperty(desk, "settings", { get: () => { throw new Error("offline"); } });
  assert.equal(await finish("square"), backWith("connected=square"));
});

test("a link that isn't ours goes nowhere", async () => {
  desk.answer = () => { throw Object.assign(new Error("bad"), { code: "invalid_state" }); };
  assert.equal(await finish("square"), null);
  assert.equal(await finish("stripe"), null);
});

test("the page is told which providers exist and how each account stands", async (t) => {
  t.mock.method(console, "error", () => {});
  desk.account = { status: "pending", id: "a1", syncedAt: null };
  desk.fresh = () => ({ status: "active", id: "a1" });
  assert.equal((await gatewaySummaries("org1")).square.account.status, "active", "an unfinished account is looked at again");
  desk.fresh = () => { throw new Error("Square is down"); };
  assert.equal((await gatewaySummaries("org1")).square.account.status, "pending");
  desk.configured = false;
  assert.deepEqual(await gatewaySummaries("org1"), { square: { configured: false }, paypal: { configured: false } });
});

test("providers know one fixed address in production, whatever deployment took the request", () => {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    assert.match(payUrl(new Request("https://preview.vercel.test/x"), "webhook/square"), /^https:\/\/geiger\.studio\/.*api\/pay\/webhook\/square$/);
  } finally {
    process.env.NODE_ENV = before;
  }
});
