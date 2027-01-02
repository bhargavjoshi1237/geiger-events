import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const js = (body) => `data:text/javascript,${encodeURIComponent(body)}`;
const mocks = {
  "@/lib/audience/resolve": js("export const resolveAudienceEmails=async()=>({emails:[]});"),
  "@/lib/supabase/admin": js("export const adminClient=()=>globalThis.__plan.db;"),
  "@/lib/supabase/select_all": js("export const selectAll=(build)=>build();"),
  "@/lib/email/notifications": js("export const sendNotificationEmail=async()=>({ok:true});"),
};
registerHooks({
  resolve(spec, ctx, next) {
    if (Object.hasOwn(mocks, spec)) return { url: mocks[spec], shortCircuit: true };
    return spec.startsWith("@/") ? next(new URL(`${spec.slice(2)}.js`, root).href, ctx) : next(spec, ctx);
  },
});

const MISSING = { code: "PGRST205", message: "Could not find the table" };
const HOUR = 3_600_000;
const state = { installed: true, mails: [], events: [], reminders: [] };

function from(table) {
  const where = [];
  const rows = { guest_emails: () => state.mails, events: () => state.events }[table] || (() => []);
  let patch = null;
  const hits = () => rows().filter((r) => where.every((w) => w(r)));
  const answer = () => {
    if (table === "guest_emails" && !state.installed) return { data: null, error: MISSING };
    if (patch) hits().forEach((r) => Object.assign(r, patch));
    return { data: hits(), error: null, ...(table === "registrations" ? { count: 0 } : {}) };
  };
  const q = { then: (ok) => Promise.resolve(answer()).then(ok), maybeSingle: async () => { const a = answer(); return { ...a, data: a.data?.[0] || null }; } };
  for (const name of ["select", "or", "not", "is", "in", "gte", "neq", "order", "limit"]) q[name] = () => q;
  q.eq = (k, v) => { where.push((r) => r[k] === v); return q; };
  q.like = (k, v) => { where.push((r) => r[k].startsWith(v.replace(/\\/g, "").slice(0, -1))); return q; };
  q.update = (p) => { patch = p; return q; };
  q.upsert = (row) => {
    if (!state.installed) return Promise.resolve({ error: MISSING });
    if (!state.mails.some((m) => m.dedupe_key === row.dedupe_key)) state.mails.push({ created_at: new Date().toISOString(), ...row });
    return Promise.resolve({ error: null });
  };
  return q;
}
globalThis.__plan = {
  db: {
    from,
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "host@x.test" } } }) } },
    rpc: async (fn, a) => {
      if (!state.installed) return { data: null, error: { code: "PGRST202" } };
      if (fn === "queue_event_reminders") { state.reminders.push(a.p_event_id); return { data: 1, error: null }; }
      if (fn === "queue_guest_email") state.mails.push({ kind: a.p_kind, to_email: a.p_to, dedupe_key: a.p_key, status: "queued" });
      return { data: [], error: null };
    },
  },
};
const { planGuestEmails } = await import("./plan.js");
const { runGuestEmails, settleGuestEmail } = await import("./runner.js");

const soldOut = (id) => ({ id, project_id: "p1", name: "Gala", status: "Sold out", event_date: "2099-01-01", event_time: "19:00", timezone: "UTC", capacity: 10, sold: 10, created_by: "u1", metadata: { alerts: [{ id: "a1", trigger: "sold_out", notifyTeam: true }] } });
const startsIn = (id, hours) => {
  const at = new Date(Date.now() + hours * HOUR).toISOString();
  return { id, project_id: "p1", name: "Talk", status: "On Sale", event_date: at.slice(0, 10), event_time: at.slice(11, 16), timezone: "UTC", metadata: {} };
};

test("without the guest emails update everything stays quiet", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  Object.assign(state, { installed: false, mails: [], events: [soldOut("e1")] });
  assert.deepEqual(await planGuestEmails(), { ok: true, off: true });
  assert.deepEqual(await runGuestEmails(), { ok: true, off: true });
  await settleGuestEmail("registration:1:Confirmed");
  assert.equal(errors.mock.callCount(), 0);
});

test("what was already true at the start is noted, and only later news is sent", async () => {
  Object.assign(state, { installed: true, mails: [], events: [soldOut("e1"), startsIn("e2", 10)], reminders: [] });
  const queued = () => state.mails.filter((m) => m.status === "queued").map((m) => [m.to_email, m.dedupe_key.split(":")[1]]);
  await planGuestEmails();
  await planGuestEmails();
  assert.deepEqual([queued(), state.reminders], [[], []]);
  state.events.push(soldOut("e3"), startsIn("e4", 23.99));
  state.mails.find((m) => m.kind === "start").created_at = new Date(Date.now() - 2 * HOUR).toISOString();
  await planGuestEmails();
  await planGuestEmails();
  assert.deepEqual(queued(), [["host@x.test", "e3"]]);
  assert.deepEqual([...new Set(state.reminders)], ["e4"]);
});

test("a first run that was cut off still counts as the start", async () => {
  Object.assign(state, { installed: true, mails: [{ kind: "start", dedupe_key: "guest_emails:start", status: "skipped", ref: {}, created_at: new Date().toISOString() }], events: [soldOut("e1")], reminders: [] });
  await planGuestEmails();
  assert.equal(state.mails.filter((m) => m.status === "queued").length, 0);
  state.events.push(soldOut("e2"));
  await planGuestEmails();
  assert.equal(state.mails.filter((m) => m.status === "queued").length, 1);
});
