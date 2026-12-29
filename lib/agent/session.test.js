import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { forgetKeys, gatewayKeys } from "./gateway.js";
import { INSTRUCTIONS } from "./instructions.js";
import { agentStatus, materialUpload, openSession } from "./session.js";
import { EVENT, PROJECT, SESSION, USER, fakeAccess, fakeEventDb, select } from "./testing/fake_event_db.js";
import { gala } from "./testing/gala.js";
import { TOOLS, VERSION } from "./tools.js";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.example";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";

const ctx = { principal: { kind: "staff", id: USER }, token: "person-token" };
const OPENED = { sessionId: SESSION, organizationId: "org-1", expiresAt: "2026-12-30T12:30:00Z", model: { id: "small", label: "Small" }, models: [], messages: [], credits: { left: 0 } };

function setup({ role, rpc = {}, keys = ["AI_KEY_ANTHROPIC"], links = [{ organisition: "org-1", project: PROJECT }], db = fakeEventDb([gala()]), updated = true } = {}) {
  const sent = [];
  const answers = { ai_open_session: OPENED, ai_session_owner: true, ai_credits: { left: 40 }, ...rpc };
  const client = (who) => ({
    from: () => (updated ? select([]) : { select: () => ({ limit: async () => ({ data: null, error: { code: "PGRST205", message: "no table" } }) }) }),
    schema: () => ({
      from: () => select(links),
      rpc: async (name, args) => {
        sent.push({ who, name, args });
        const answer = answers[name];
        return answer?.code ? { data: null, error: answer } : { data: answer, error: null };
      },
    }),
    storage: { from: (bucket) => ({ createSignedUploadUrl: async (path) => ({ data: { path, signedUrl: `https://project.example/${bucket}/${path}?token=x` }, error: null }) }) },
  });
  const deps = { ...fakeAccess(db, role), admin: () => client("admin"), person: () => client("person"), keys: async () => { if (keys instanceof Error) throw keys; return keys; } };
  return { sent, deps };
}

test("a session keeps the instructions and tools on the server and stores only the token's hash", async () => {
  const { sent, deps } = setup();
  const session = await openSession(ctx, { eventId: EVENT, resume: true }, deps);
  const { p } = sent[0].args;
  assert.equal(sent[0].who, "admin");
  assert.equal(Buffer.from(session.token, "base64url").length, 32);
  assert.equal(p.token_hash, createHash("sha256").update(session.token).digest("hex"));
  assert.doesNotMatch(JSON.stringify(p), new RegExp(session.token));
  assert.deepEqual([p.user_id, p.project_id, p.product, p.subject_id, p.resume, p.model_id], [USER, PROJECT, "events", EVENT, true, null]);
  assert.deepEqual([p.instructions, p.tools, p.version, p.keys], [INSTRUCTIONS, TOOLS, VERSION, ["AI_KEY_ANTHROPIC"]]);
  assert.deepEqual({ ...session, token: "" }, { ...OPENED, token: "", gatewayUrl: "https://project.example/functions/v1/ai-gateway", changes: [] });
});

test("every reason a session can't open is a plain sentence", async () => {
  const open = (options) => openSession(ctx, { eventId: EVENT }, setup(options).deps);
  await assert.rejects(open({ role: { permissions: ["events.events.view"] } }), { status: 403 });
  await assert.rejects(open({ keys: [] }), { code: "not_configured", status: 503 });
  await assert.rejects(open({ rpc: { ai_open_session: { code: "PGRST202", message: "no function" } } }), { code: "not_configured", status: 503 });
  await assert.rejects(open({ rpc: { ai_open_session: { error: "not_configured" } } }), { code: "not_configured", status: 503 });
  await assert.rejects(open({ rpc: { ai_open_session: { error: "no_organization" } } }), { code: "no_organization", status: 409, message: /isn't part of an organization/ });
  await assert.rejects(open({ rpc: { ai_open_session: { error: "many_organizations" } } }), { status: 409, message: /more than one organization/ });
  await assert.rejects(open({ rpc: { ai_open_session: { error: "not_allowed" } } }), { status: 403, message: /Only members/ });
});

test("status is an answer, never an error", async () => {
  const status = (options, projectId = PROJECT) => {
    const { deps } = setup(options);
    return agentStatus(ctx, projectId, deps);
  };
  const off = { ready: false, credits: null };
  assert.deepEqual(await status(), { ready: true, credits: { left: 40 } });
  assert.deepEqual(await status({ links: [], rpc: { ai_credits: null } }), { ready: true, credits: null });
  assert.equal((await status({ role: { scope: { event: [EVENT] } } })).ready, true);
  assert.deepEqual(await status({ keys: [] }), off);
  assert.deepEqual(await status({ keys: new Error("down") }), off);
  assert.deepEqual(await status({ rpc: { ai_credits: { code: "PGRST202", message: "no function" } } }), off);
  assert.deepEqual(await status({ updated: false }), off);
  assert.deepEqual(await status({}, null), off);
  assert.deepEqual(await status({ role: { member: false } }), off);
});

test("credits are read as the person", async () => {
  const { sent, deps } = setup();
  await agentStatus(ctx, PROJECT, deps);
  assert.deepEqual(sent, [{ who: "person", name: "ai_credits", args: { p_org: "org-1" } }]);
});

test("a file goes to its own conversation under a random name", async () => {
  const file = { eventId: EVENT, sessionId: SESSION, name: "../poster.png", type: "image/png", size: 2048 };
  const { deps } = setup();
  const { path, uploadUrl } = await materialUpload(ctx, file, deps);
  assert.match(path, new RegExp(`^${SESSION}/[0-9a-f-]{36}\\.png$`));
  assert.match(uploadUrl, /ai-material/);
  await assert.rejects(materialUpload(ctx, { ...file, type: "text/html" }, deps), { status: 400, message: /JPG, PNG, WebP, GIF or PDF/ });
  await assert.rejects(materialUpload(ctx, { ...file, type: "constructor" }, deps), { status: 400 });
  await assert.rejects(materialUpload(ctx, { ...file, size: 0 }, deps), { status: 400 });
  await assert.rejects(materialUpload(ctx, { ...file, size: 10 * 1024 * 1024 + 1 }, deps), { status: 413 });
  await assert.rejects(materialUpload(ctx, { ...file, sessionId: "../x" }, deps), { status: 404 });
  await assert.rejects(materialUpload(ctx, file, setup({ rpc: { ai_session_owner: false } }).deps), { status: 404 });
  await assert.rejects(materialUpload(ctx, file, setup({ rpc: { ai_session_owner: { code: "PGRST202", message: "none" } } }).deps), { code: "not_configured" });
});

test("the gateway is asked for its keys once a minute", async () => {
  forgetKeys();
  const asked = [];
  const request = async (url, options) => {
    asked.push([url, options.headers.apikey]);
    return Response.json({ ok: true, keys: ["AI_KEY_DEEPSEEK"] });
  };
  assert.deepEqual(await gatewayKeys({ request, now: 0 }), ["AI_KEY_DEEPSEEK"]);
  assert.deepEqual(await gatewayKeys({ request, now: 59_000 }), ["AI_KEY_DEEPSEEK"]);
  assert.deepEqual(asked, [["https://project.example/functions/v1/ai-gateway", "service-key"]]);
  await gatewayKeys({ request, now: 61_000 });
  assert.equal(asked.length, 2);
  forgetKeys();
  assert.deepEqual(await gatewayKeys({ request: async () => new Response("", { status: 404 }), now: 0 }), []);
  forgetKeys();
  await assert.rejects(gatewayKeys({ request: async () => { throw new Error("offline"); }, now: 0 }), { status: 503, code: "service_unavailable" });
});
