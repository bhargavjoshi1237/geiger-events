import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// With bulk sending off, no route, button or timed job may send, schedule or start a campaign or a drip sequence.
const PROJECT = "aaaaaaaa-0000-4000-8000-000000000001";
const fake = { mails: [], writes: [], calls: [], tables: {}, claimed: [] };
globalThis.__sending = fake;

function from(table) {
  const where = [];
  let patch = null;
  const hits = () => (fake.tables[table] || []).filter((r) => where.every((w) => w(r)));
  const run = () => {
    const rows = hits();
    if (patch) for (const row of rows) { Object.assign(row, patch); fake.writes.push({ table, ...patch }); }
    return { data: rows, error: null };
  };
  const q = { then: (ok) => Promise.resolve(run()).then(ok), maybeSingle: async () => ({ data: run().data[0] || null, error: null }) };
  for (const name of ["select", "is", "not", "or", "lte", "gte", "order", "limit"]) q[name] = () => q;
  q.eq = (k, v) => { where.push((r) => r[k] === v); return q; };
  q.in = (k, list) => { where.push((r) => list.includes(r[k])); return q; };
  q.update = (p) => { patch = p; return q; };
  q.upsert = (rows) => { fake.writes.push({ table, added: [rows].flat().length }); return q; };
  return q;
}
fake.db = {
  from,
  schema: () => ({ from: () => from("projects") }),
  rpc: async (fn) => {
    fake.calls.push(fn);
    return { data: fn === "claim_messages" ? fake.claimed.splice(0) : [], error: null };
  },
};

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "next/server": js("export const after=(f)=>globalThis.__sending.calls.push('after');"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__sending.db;"),
  "@/lib/supabase/contacts": js("export const listGuests=async()=>[];export const normalizeContact=(r)=>r;"),
  "@/lib/supabase/segments": js("export const listSegments=async()=>[];export const isSegmentMember=()=>true;"),
  "@/lib/connections/store": js("export const loadConnection=async()=>null;export const noteConnection=async()=>{};"),
  "@/lib/guest_emails/runner": js("export const guestBaseUrl=()=>'https://x.test/events';"),
  "@/lib/push/server/message": js("export const sendPushMessage=async(m)=>{globalThis.__sending.mails.push(m);return {ok:true};};"),
  "@/lib/email/client": js("export const sendSuiteEmail=async(m)=>{globalThis.__sending.mails.push(m);return {ok:true};};"),
  "@/lib/email/notifications": js("export const sendNotificationEmail=async(m)=>{globalThis.__sending.mails.push(m);return {ok:true};};"),
};
registerHooks({
  resolve(spec, ctx, next) {
    if (Object.hasOwn(mocks, spec)) return { url: mocks[spec], shortCircuit: true };
    return spec.startsWith("@/") ? next(new URL(`${spec.slice(2)}.js`, root).href, ctx) : next(spec, ctx);
  },
});
const { SENDING_OFF, SENDING_ON } = await import("./sending.js");
const { advanceCampaigns, expandCampaign, runCampaignAction } = await import("./server.js");
const { advanceEnrolments, enrol, enrolAudience, enrolFromEvent, planDateSequences } = await import("../sequences/server.js");
const { runMessages } = await import("../messaging/sender.js");
const { kickMessages } = await import("../messaging/kick.js");

const campaign = (status, more = {}) => ({
  id: "c1", project_id: PROJECT, name: "News", channel: "email", type: "newsletter", status, content: { subject: "News", body: "Hello" }, audience: {}, ab: {}, schedule: {}, deleted_at: null, expanded_at: null, scheduled_at: "2020-01-01T00:00:00Z", ...more,
});
const sequence = { id: "s1", project_id: PROJECT, module: "sequence", active: true, activated_at: "2020-01-01T00:00:00Z", deleted_at: null, config: { trigger: "manual", steps: [{ id: "a", channel: "email", subject: "Hi", body: "Hello" }] } };
const reset = (tables = {}) => Object.assign(fake, { mails: [], writes: [], calls: [], claimed: [], tables });
const quiet = () => assert.deepEqual([fake.mails, fake.writes, fake.calls], [[], [], []]);

test("bulk sending is off", () => {
  assert.equal(SENDING_ON, false);
});

test("no campaign button sends, schedules or restarts anything", async () => {
  for (const [action, status] of [["send", "draft"], ["send", "scheduled"], ["schedule", "draft"], ["resume", "paused"], ["retry", "sent"], ["test", "draft"], ["stop", "paused"]]) {
    const row = campaign(status, { expanded_at: "2026-01-01T00:00:00Z" });
    reset({ campaigns: [row] });
    await assert.rejects(runCampaignAction(fake.db, row, action, { schedule: { mode: "at", at: "2099-01-01T00:00:00Z" }, userEmail: "me@x.test" }), { message: SENDING_OFF, status: 409 }, action);
    assert.equal(row.status, status);
    quiet();
  }
});

test("an old schedule can still be undone", async () => {
  const row = campaign("scheduled");
  reset({ campaigns: [row] });
  await runCampaignAction(fake.db, { ...row }, "unschedule");
  assert.equal(row.status, "draft");
  assert.deepEqual(fake.mails, []);
});

test("the timer leaves campaigns that were already scheduled or under way alone", async () => {
  const rows = [campaign("scheduled"), campaign("sending", { id: "c2" })];
  reset({ campaigns: rows });
  assert.deepEqual(await advanceCampaigns(fake.db), { ok: true, off: true });
  assert.equal(await expandCampaign(fake.db, rows[1]), null);
  kickMessages();
  assert.deepEqual(rows.map((r) => r.status), ["scheduled", "sending"]);
  quiet();
});

test("nobody joins or moves on in a drip sequence", async () => {
  reset({ campaign_assets: [sequence] });
  const event = { id: "e1", project_id: PROJECT, event_date: "2099-01-01" };
  assert.equal(await enrol(fake.db, sequence, [{ email: "ada@x.test" }], { event }), 0);
  assert.equal(await enrolFromEvent(fake.db, { type: "ticket.purchased", project_id: PROJECT, data: { email: "ada@x.test" } }, event), 0);
  assert.equal(await planDateSequences(fake.db), 0);
  assert.equal(await advanceEnrolments(fake.db), 0);
  quiet();
  fake.tables.campaign_settings = [];
  await assert.rejects(enrolAudience(fake.db, sequence, { audience: { source: "contacts" } }), { message: SENDING_OFF });
  assert.deepEqual([fake.mails, fake.writes], [[], []]);
});

test("queued campaign and drip messages go back untouched, never marked as sent", async () => {
  const row = (id, source) => ({ id, project_id: PROJECT, source, source_id: "c1", channel: "email", address: "ada@x.test", name: "Ada", status: "sending", attempts: 1, send_after: new Date().toISOString() });
  const sends = [row("m1", "campaign"), row("m2", "sequence")];
  reset({ message_sends: sends, campaigns: [campaign("sending")] });
  fake.claimed = sends.map((s) => ({ ...s }));
  const counts = await runMessages();
  assert.deepEqual([counts.sent, counts.failed, fake.mails], [0, 0, []]);
  for (const s of sends) {
    assert.deepEqual([s.status, s.attempts, s.sent_at], ["queued", 0, undefined]);
    assert.ok(new Date(s.send_after) > new Date());
  }
});
