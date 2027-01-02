import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const PROJECT = "aaaaaaaa-0000-4000-8000-000000000001";
const id = (n) => `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`;
const fake = { sends: [], optouts: [], mails: [], switchedOff: false };
globalThis.__sender = fake;

const settings = [{ project_id: PROJECT, config: { deliverability: { fromName: "Acme", footerAddress: "1 High St, Leeds" } } }];
const campaigns = [{ id: id(900), type: "newsletter", content: { subject: "News", blocks: [{ id: "a", type: "text", text: "Hello" }] }, ab: {}, audience: { source: "contacts" } }];
const tables = () => ({ message_sends: fake.sends, campaign_settings: settings, campaigns });
function from(table) {
  const where = [];
  let patch = null;
  const hits = () => (tables()[table] || []).filter((r) => where.every((w) => w(r)));
  const run = () => ({ data: patch ? hits().map((r) => Object.assign(r, patch)) : hits(), error: null });
  const q = {
    select: () => q, is: () => q, update: (p) => { patch = p; return q; },
    eq: (k, v) => { where.push((r) => r[k] === v); return q; }, in: (k, list) => { where.push((r) => list.includes(r[k])); return q; },
    maybeSingle: async () => ({ data: hits()[0] || null, error: null }), then: (ok) => Promise.resolve(run()).then(ok),
  };
  return q;
}
// The same two rules as the SQL: a claimed row is nobody else's, and someone who opted out since is skipped.
const rpc = async (fn, a) => {
  if (fn === "message_opt_out") {
    const send = fake.sends.find((s) => s.id === a.p_send);
    if (send) fake.optouts.push({ project_id: send.project_id, address: send.address });
    return { data: Boolean(send), error: null };
  }
  if (fn !== "claim_messages") return { data: null, error: null };
  const out = fake.sends.filter((s) => s.status === "queued").slice(0, a.p_limit).filter((s) => {
    const left = fake.optouts.some((o) => o.project_id === s.project_id && o.address === s.address);
    Object.assign(s, left ? { status: "skipped" } : { status: "sending", attempts: s.attempts + 1 });
    return !left;
  });
  return { data: out.map((s) => ({ ...s })), error: null };
};
fake.db = { from, rpc, schema: () => ({ from: () => from("projects") }) };

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__sender.db;"),
  // The queue itself is tested as it works once bulk sending is on; lib/campaigns/sending.test.js covers it being off.
  "@/lib/campaigns/sending": js("export const isHeld=()=>false;"),
  "@/lib/connections/store": js("export const loadConnection=async()=>null;export const noteConnection=async()=>{};"),
  "@/lib/guest_emails/runner": js("export const guestBaseUrl=()=>'https://x.test/events';"),
  "@/lib/push/server/message": js("export const sendPushMessage=async()=>({ok:true});"),
  "@/lib/email/notifications": js("export const sendNotificationEmail=async(m)=>{const f=globalThis.__sender;if(f.switchedOff)return {ok:false,skipped:true};f.mails.push(m);return {ok:true,providerId:'p'};};"),
};
registerHooks({
  resolve(spec, ctx, next) {
    if (Object.hasOwn(mocks, spec)) return { url: mocks[spec], shortCircuit: true };
    return spec.startsWith("@/") ? next(new URL(`${spec.slice(2)}.js`, root).href, ctx) : next(spec, ctx);
  },
});
const { runMessages } = await import("./sender.js");
const oneClick = await import("../../app/e/m/[id]/one-click/route.js");

const queue = (n) => {
  Object.assign(fake, { mails: [], optouts: [], switchedOff: false });
  fake.sends = Array.from({ length: n }, (_, i) => ({ id: id(i + 1), project_id: PROJECT, source: "campaign", source_id: id(900), channel: "email", address: `p${i + 1}@x.test`, name: "Ada", status: "queued", attempts: 0, send_after: new Date().toISOString(), created_at: new Date().toISOString() }));
};
const click = (n, method = "POST") => oneClick[method](new Request("https://x.test/"), { params: Promise.resolve({ id: id(n) }) });

test("two runs at once send each message once, under a key the mail service can recognise", async () => {
  queue(120);
  await Promise.all([runMessages(), runMessages()]);
  assert.equal(fake.mails.length, 120);
  assert.equal(new Set(fake.mails.map((m) => m.idempotencyKey)).size, 120);
  assert.ok(fake.sends.every((s) => s.status === "sent"));
});

test("every campaign email can be left with one click and says who sent it", async () => {
  queue(1);
  await runMessages();
  const [mail] = fake.mails;
  assert.equal(mail.headers["List-Unsubscribe"], `<https://x.test/events/e/m/${id(1)}/one-click>`);
  assert.equal(mail.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  assert.ok(mail.html.includes(`/e/m/${id(1)}/unsubscribe`) && mail.html.includes("1 High St, Leeds"));
});

test("someone who unsubscribes gets nothing that was still waiting", async () => {
  queue(2);
  assert.equal((await click(1)).status, 200);
  await runMessages();
  assert.deepEqual([fake.mails.map((m) => m.to), fake.sends.map((s) => s.status)], [["p2@x.test"], ["skipped", "sent"]]);
});

test("opening the link doesn't unsubscribe, because link scanners open links too", async () => {
  queue(1);
  assert.equal((await click(1, "GET")).status, 302);
  assert.deepEqual([fake.optouts.length, (await click(77)).status], [0, 404]);
});

test("a switch turned off in Settings holds the email back and says so", async () => {
  queue(1);
  fake.switchedOff = true;
  await runMessages();
  assert.deepEqual([fake.mails.length, fake.sends[0].status], [0, "skipped"]);
});
