import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// A tiny events.job_state with the same rule as the SQL claim: one caller gets the job, nobody else until it is due again.
const state = new Map();
const db = {
  from: () => ({ select: async () => (state.broken ? { data: null, error: { message: "down" } } : { data: [...state.values()], error: null }) }),
  rpc: async (fn, a) => {
    const row = state.get(a.p_key) || { key: a.p_key, last_started_at: null, lease_until: null };
    if (fn === "finish_job") state.set(a.p_key, { ...row, lease_until: null, ok: a.p_ok, error: a.p_error });
    else {
      const now = Date.now();
      if ((row.lease_until && new Date(row.lease_until) > now) || (row.last_started_at && now - new Date(row.last_started_at) < a.p_every_seconds * 1000)) return { data: false, error: null };
      state.set(a.p_key, { ...row, last_started_at: new Date(now).toISOString(), lease_until: new Date(now + a.p_lease_seconds * 1000).toISOString() });
    }
    return { data: true, error: null };
  },
};
globalThis.__jobsDb = db;
const admin = `data:text/javascript,${encodeURIComponent("export const adminClient=()=>globalThis.__jobsDb;")}`;
registerHooks({ resolve: (spec, ctx, next) => (spec === "../supabase/admin.js" ? { url: admin, shortCircuit: true } : next(spec, ctx)) });
const { runDueJobs } = await import("./runner.js");
const statuses = (r) => r.jobs.map((j) => `${j.key}:${j.status}`).sort();

test("two calls at the same moment run each job once", async () => {
  state.clear();
  const ran = [];
  const jobs = ["a", "b", "c"].map((key) => ({ key, everyMinutes: 1, run: async () => { ran.push(key); await new Promise((r) => setTimeout(r, 5)); } }));
  await Promise.all([runDueJobs(jobs), runDueJobs(jobs)]);
  assert.deepEqual(ran.sort(), ["a", "b", "c"]);
  await runDueJobs(jobs);
  assert.equal(ran.length, 3);
});

test("a job that breaks is noted and doesn't stop the others", async (t) => {
  t.mock.method(console, "error", () => {});
  state.clear();
  const result = await runDueJobs([
    { key: "bad", everyMinutes: 1, run: async () => { throw new Error("boom"); } },
    { key: "refused", everyMinutes: 1, run: async () => ({ ok: false, error: "no key" }) },
    { key: "good", everyMinutes: 1, run: async () => ({ sent: 1 }) },
  ]);
  assert.deepEqual(statuses(result), ["bad:failed", "good:done", "refused:failed"]);
  assert.deepEqual([state.get("bad").error, state.get("refused").error, state.get("good").ok], ["boom", "no key", true]);
});

test("with too little time left a job waits, unclaimed, for the next call", async () => {
  state.clear();
  const jobs = [{ key: "slow", everyMinutes: 1, run: async () => assert.fail("must not start") }];
  assert.deepEqual(statuses(await runDueJobs(jobs, { budgetMs: 1000 })), ["slow:postponed"]);
  assert.equal(state.size, 0);
});

test("when the database is down nothing runs", async (t) => {
  t.mock.method(console, "error", () => {});
  state.clear();
  state.broken = true;
  assert.equal((await runDueJobs([{ key: "a", everyMinutes: 1, run: () => assert.fail("must not start") }])).ok, false);
  state.broken = false;
});
