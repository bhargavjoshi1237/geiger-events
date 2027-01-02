import { adminClient } from "../supabase/admin.js";

import { dueJobs, SLACK_MS } from "./schedule.js";

const DEFAULT_BUDGET_MS = 40_000;
// A job that would get less than this waits for the next call.
const MIN_BUDGET_MS = 8_000;
const AT_ONCE = 4;
// Longer than the route may live, so a run that was cut off frees its job by itself.
const LEASE_SECONDS = 120;

async function runOne(sb, job, { now, request, until }) {
  const budgetMs = Math.min(job.budgetMs || DEFAULT_BUDGET_MS, until - Date.now());
  if (budgetMs < MIN_BUDGET_MS) return { key: job.key, status: "postponed" };
  const { data: claimed, error } = await sb.rpc("claim_job", {
    p_key: job.key,
    p_every_seconds: Math.max(1, Math.round(job.everyMinutes * 60 - SLACK_MS / 1000)),
    p_lease_seconds: LEASE_SECONDS,
  });
  if (error) {
    console.error("[jobs.claim]", job.key, error.message);
    return { key: job.key, status: "error", error: error.message };
  }
  if (!claimed) return { key: job.key, status: "taken" };

  const started = Date.now();
  let result = {};
  let failure = null;
  try {
    result = (await job.run({ now, budgetMs, request })) || {};
    if (result.ok === false) failure = String(result.error || "failed");
  } catch (e) {
    console.error("[jobs.run]", job.key, e);
    failure = String(e?.message || e);
  }
  const { error: saveError } = await sb.rpc("finish_job", {
    p_key: job.key, p_ok: !failure, p_error: failure?.slice(0, 500) || null, p_ms: Date.now() - started, p_result: result,
  });
  if (saveError) console.error("[jobs.finish]", job.key, saveError.message);
  return { key: job.key, status: failure ? "failed" : "done", ms: Date.now() - started, ...(failure ? { error: failure } : {}) };
}

// Runs every job that is due. Two calls at the same moment are fine: each job is claimed by one of them.
export async function runDueJobs(jobs, { now = new Date(), request = null, budgetMs = 50_000 } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const until = Date.now() + budgetMs;
  const { data: states, error } = await sb.from("job_state").select("key,last_started_at,lease_until");
  if (error) {
    console.error("[jobs.state]", error.message);
    return { ok: false, error: "Couldn't read the job list." };
  }
  const queue = dueJobs(jobs, states, now.getTime());
  const results = [];
  const work = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) results.push(await runOne(sb, job, { now, request, until }));
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  // One broken job is recorded in events.job_state; it doesn't make the whole call fail.
  return { ok: true, jobs: results };
}
