// Which jobs to run now, and in what order. Pure, so it can be tested without a database.

const MINUTE = 60_000;

// Tolerance for a scheduler that ticks a few seconds early; without it a one-minute job would skip every other tick.
export const SLACK_MS = 10_000;

export function isDue(job, state, now = Date.now()) {
  if (state?.lease_until && new Date(state.lease_until).getTime() > now) return false;
  if (!state?.last_started_at) return true;
  return now - new Date(state.last_started_at).getTime() >= job.everyMinutes * MINUTE - SLACK_MS;
}

// Due jobs, the most overdue (relative to their own gap) first, so a busy minute never starves one of them.
export function dueJobs(jobs, states, now = Date.now()) {
  const byKey = new Map((states || []).map((s) => [s.key, s]));
  const overdue = (job) => {
    const last = byKey.get(job.key)?.last_started_at;
    return last ? (now - new Date(last).getTime()) / (job.everyMinutes * MINUTE) : Number.POSITIVE_INFINITY;
  };
  return jobs
    .filter((job) => isDue(job, byKey.get(job.key), now))
    .map((job, index) => ({ job, index, late: overdue(job) }))
    .sort((a, b) => (a.late === b.late ? a.index - b.index : b.late - a.late))
    .map((entry) => entry.job);
}
