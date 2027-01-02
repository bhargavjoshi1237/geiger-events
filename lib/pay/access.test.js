import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "next/server": js("export const NextResponse={json:(body,init)=>Response.json(body,init)};"),
  "@/lib/supabase/admin": js("export const adminClient=()=>({});"),
  "@/lib/supabase/events": js("export const getEvent=async(id)=>({id,projectId:id==='mine'?'p1':'other'});"),
  "@/lib/pay/card_rules": js("const save=(...a)=>{globalThis.__team.saved.push(a);};export const projectCardRules=async()=>({});export const eventCardRules=async()=>null;export const saveProjectCardRules=async(...a)=>save(...a);export const saveEventCardRules=async(...a)=>save(...a);"),
  "@/lib/pay/server": js("export const pay={configured:true};export const projectPayments=async()=>({cardProvider:'square'});export const projectOrganization=async(id)=>id==='p1'?'org1':null;export const sessionClient=async()=>globalThis.__team.session;export const channelFromParam=()=>({});export const stripeForChannel=()=>({stripe:globalThis.__team.stripe});"),
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(mocks, specifier)) return { url: mocks[specifier], shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.js`, root).href, context);
    return next(specifier, context);
  },
});
const rulesRoute = await import("../../app/api/pay/card-rules/route.js");
const nameRoute = await import("../../app/api/checkout/name/route.js");

let team;
beforeEach(() => {
  team = globalThis.__team = { user: { id: "u1" }, member: true, owner: true, saved: [] };
  team.session = {
    auth: { getUser: async () => ({ data: { user: team.user } }) },
    rpc: async () => ({ data: team.member }),
    schema: (name) => ({ rpc: async () => ({ data: name === "pay" ? team.owner : true }) }),
  };
});
const request = (body) => new Request("https://x.test/api", { method: "POST", body: JSON.stringify(body) });
const save = async (body) => (await rulesRoute.PUT(request({ projectId: "p1", rules: { checks: { cvc: "fail" } }, ...body }))).status;

test("only an organization owner can change card rules", async () => {
  assert.equal(await save(), 200);
  assert.equal(team.saved.length, 1);
  team.owner = false;
  assert.equal(await save(), 403);
  team.member = false;
  assert.equal((await rulesRoute.GET(new Request("https://x.test/api?projectId=p1"))).status, 403);
  team.user = null;
  assert.equal(await save(), 401);
  assert.equal(team.saved.length, 1);
});

test("an event's rules are saved only through its own project", async () => {
  assert.equal(await save({ eventId: "theirs" }), 404);
  assert.equal(await save({ eventId: "mine" }), 200);
  assert.equal(await save({ eventId: "mine", rules: null }), 200);
  assert.deepEqual(team.saved.map(([where, rules]) => [where.eventId, rules === null]), [["mine", false], ["mine", true]]);
});

test("rules that would refuse every card aren't saved", async () => {
  assert.equal(await save({ rules: { blockedFunding: ["credit", "debit", "prepaid"] } }), 400);
  assert.equal(await save({ rules: null }), 400);
  assert.equal(team.saved.length, 0);
});

test("a buyer's name is only saved on an open Express Lane payment", async () => {
  const session = { id: "cs_1", status: "open", metadata: { express: "1" } };
  const updates = [];
  team.stripe = { checkout: { sessions: { retrieve: async () => session, update: async (id, patch) => updates.push(patch) } } };
  const send = async (name = " Ada ") => (await nameRoute.POST(request({ sessionId: "cs_1", pay: "demo", name }))).status;
  assert.equal(await send(), 200);
  assert.deepEqual(updates, [{ metadata: { name: "Ada" } }]);
  assert.equal(await send("  "), 400);
  session.status = "complete";
  assert.equal(await send(), 409);
  Object.assign(session, { status: "open", metadata: { express: "" } });
  assert.equal(await send(), 409);
  assert.equal(updates.length, 1);
});
