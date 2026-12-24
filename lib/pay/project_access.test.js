import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const root = new URL("../../", import.meta.url);
const mocks = {
  "@/lib/pay/server": js("const g=()=>globalThis.__access;export const projectOrganization=async()=>g().org;export const sessionClient=async()=>g().session;export const getDemoMode=async()=>false;export const saveDemoMode=async(p,v)=>{g().saved.push([p,v]);return v;};export const pay={configured:true,accounts:{summary:async()=>({status:'active',id:'a1',syncedAt:new Date().toISOString()}),refresh:async()=>{g().saved.push('refresh');return {};},disconnect:async()=>{g().saved.push('disconnect');return {};},startOnboarding:async()=>{g().saved.push('connect');return {url:'x'};}}};"),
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
  assert.deepEqual(p.saved, ["connect", "refresh", "disconnect", ["p1", true]]);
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
