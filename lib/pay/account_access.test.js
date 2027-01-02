import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const root = new URL("../../", import.meta.url);
const mocks = {
  "@/lib/pay/server": js("const g=()=>globalThis.__access;export const projectOrganization=async()=>g().org;export const sessionClient=async()=>g().session;export const projectPayments=async()=>({demoMode:false,cardProvider:'stripe',paypal:false});export const saveProjectPayments=async(p,v)=>{g().saved.push([p,v]);return v;};export const pay={configured:true,methods:{list:async()=>({methods:[]}),update:async()=>{g().saved.push('methods');return {methods:[]};}},accounts:{summary:async()=>({status:'active',id:'a1',syncedAt:new Date().toISOString()}),refresh:async()=>{g().saved.push('refresh');return {};},disconnect:async()=>{g().saved.push('disconnect');return {};},startOnboarding:async()=>{g().saved.push('connect');return {url:'x'};}}};"),
  "@/lib/pay/gateways": js("const g=()=>globalThis.__access;const save=(x)=>{g().saved.push(x);return {};};export const isStale=()=>false;export const gatewaySummaries=async()=>({});export const requireGateway=()=>({label:'Square',accounts:{start:async()=>{save('start');return {url:'x'};},refresh:async()=>save('refresh'),disconnect:async()=>save('disconnect')},settings:{update:async()=>save('settings'),read:async()=>({methods:[]})},payouts:{overview:async()=>({balance:1})}});"),
  "@/lib/pay/connect_cookie": js("export const connectCookie=()=>({});"),
  "@/lib/pay/urls": js("export const payUrl=()=>'https://geiger.studio/cb';"),
  "@/lib/waitlist/serve": js("export const releaseHoldsThrough=async()=>{};"),
  "next/headers": js("export const cookies=async()=>({set(){}});"),
  "@/lib/stripe/server": js("export const isDemoConfigured=()=>true;"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const route = await import("../../app/api/pay/account/route.js");
const gateway = await import("../../app/api/pay/gateway/route.js");
const gatewaySettings = await import("../../app/api/pay/gateway/settings/route.js");
const methods = await import("../../app/api/pay/methods/route.js");
const payouts = await import("../../app/api/pay/payouts/route.js");

// What the database would answer for this person.
function person({ member = true, project = true, billing = true, owner = true, signedIn = true, broken = null } = {}) {
  const answers = { is_org_member: member, can_access_project: project, rbac_allows: billing, can_manage: owner, rbac_ensure_membership: null };
  const calls = [];
  const rpc = async (name, args) => {
    calls.push([name, args]);
    return broken === name ? { data: null, error: { message: "down" } } : { data: answers[name], error: null };
  };
  const org = { select: () => org, eq: () => org, maybeSingle: async () => ({ data: { name: "Ada Events" } }) };
  const session = { rpc, from: () => org, schema: () => ({ rpc }), auth: { getUser: async () => ({ data: { user: signedIn ? { id: "u1" } : null } }) } };
  globalThis.__access = { org: "org1", session, saved: [], calls };
  return globalThis.__access;
}

const url = "https://geiger.studio/events/api/pay/account";
const read = () => route.GET(new Request(`${url}?projectId=p1`));
const write = (method, body = {}) => route[method](new Request(url, { method, headers: { origin: "https://geiger.studio" }, body: JSON.stringify({ projectId: "p1", ...body }) }));
const WRITES = [["POST", { country: "US", returnUrl: "https://geiger.studio/events" }], ["PATCH"], ["DELETE"], ["PUT", { demoMode: true }]];

test("someone in the organization without access to the project reaches nothing", async () => {
  const p = person({ project: false });
  assert.equal((await read()).status, 403);
  for (const [method, body] of WRITES) assert.equal((await write(method, body)).status, 403, method);
  assert.deepEqual(p.saved, []);
  assert.deepEqual(p.calls.find(([name]) => name === "can_access_project")[1], { target: "p1" });
});

test("staff without the billing permission can read the status and change nothing", async () => {
  const p = person({ billing: false });
  const response = await read();
  assert.equal(response.status, 200);
  assert.equal((await response.json()).canManage, false);
  for (const [method, body] of WRITES) assert.equal((await write(method, body)).status, 403, method);
  assert.deepEqual(p.saved, []);
  assert.deepEqual(p.calls.find(([name]) => name === "rbac_allows")[1], { p_permission: "events.billing.manage", p_project: "p1" });
});

test("the billing permission alone doesn't make someone an owner", async () => {
  const p = person({ owner: false });
  assert.equal((await (await read()).json()).canManage, false);
  assert.equal((await write("PUT", { demoMode: true })).status, 403);
  assert.deepEqual(p.saved, []);
});

test("an owner who manages billing can do all of it", async () => {
  const p = person();
  assert.equal((await (await read()).json()).canManage, true);
  for (const [method, body] of WRITES) assert.equal((await write(method, body)).status, 200, method);
  assert.deepEqual(p.saved, ["connect", "refresh", "disconnect", ["p1", { demoMode: true }]]);
});

test("a check that can't be read lets nobody in", async () => {
  for (const broken of ["is_org_member", "can_access_project", "rbac_allows"]) {
    const p = person({ broken });
    assert.equal((await write("DELETE")).status, 500, broken);
    assert.deepEqual(p.saved, []);
  }
  person({ signedIn: false });
  assert.equal((await read()).status, 401);
});

const send = (handler, method, body = {}) =>
  handler(new Request("https://geiger.studio/events/api/pay", { method, headers: { origin: "https://geiger.studio" }, body: JSON.stringify({ projectId: "p1", provider: "square", ...body }) }));
const GATEWAY_WRITES = [
  [gateway.POST, "POST", { returnUrl: "https://geiger.studio/events" }],
  [gateway.PATCH, "PATCH"],
  [gateway.DELETE, "DELETE"],
  [gatewaySettings.PATCH, "PATCH", { changes: {} }],
  [methods.PATCH, "PATCH", { changes: {} }],
];

test("Square, PayPal and payment methods follow the same rules as Stripe", async () => {
  for (const blocked of [{ project: false }, { billing: false }]) {
    const p = person(blocked);
    for (const [handler, method, body] of GATEWAY_WRITES) assert.equal((await send(handler, method, body)).status, 403, method);
    assert.deepEqual(p.saved, []);
  }
  const p = person();
  for (const [handler, method, body] of GATEWAY_WRITES) assert.equal((await send(handler, method, body)).status, 200, method);
  assert.deepEqual(p.saved, ["start", "refresh", "disconnect", "settings", "methods"]);
});

test("payouts are only for the people who manage the money", async () => {
  const see = () => payouts.GET(new Request("https://geiger.studio/events/api/pay/payouts?projectId=p1&provider=square"));
  for (const blocked of [{ project: false }, { billing: false }, { owner: false }]) {
    person(blocked);
    assert.equal((await see()).status, 403);
  }
  person();
  assert.equal((await see()).status, 200);
});
