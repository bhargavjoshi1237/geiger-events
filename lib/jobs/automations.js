import { advanceEnrolments, enrolFromEvent, planDateSequences } from "@/lib/sequences/server";
import { tellFollowers } from "@/lib/discovery/followers";
import { adminClient } from "@/lib/supabase/admin";
import { planTimedWorkflows } from "@/lib/workflows/plan";
import { advanceRuns, startRuns } from "@/lib/workflows/run";

const NO_KEY = { ok: false, error: "The service role key isn't set." };
const TOO_OLD_MS = 48 * 3_600_000;

// Reads what happened since the last run, starts workflows and sequences for it, then carries on everything that is due.
export async function runAutomations({ now = new Date(), budgetMs = 40_000 } = {}) {
  const sb = adminClient();
  if (!sb) return NO_KEY;
  const until = Date.now() + budgetMs / 2;
  const counts = { noted: 0, started: 0, enrolled: 0, followers: 0 };
  while (Date.now() < until) {
    const { data: items, error } = await sb.rpc("claim_automation_events", { p_limit: 50 });
    if (error) return { ok: false, error: error.message, ...counts };
    if (!items?.length) break;
    const eventIds = [...new Set(items.map((i) => i.event_id).filter(Boolean))];
    const { data: events, error: eventsError } = eventIds.length ? await sb.from("events").select("*").in("id", eventIds) : { data: [] };
    if (eventsError) return { ok: false, error: eventsError.message, ...counts };
    const byId = new Map(events.map((e) => [e.id, e]));
    for (const item of items) {
      let failure = null;
      try {
        const event = byId.get(item.event_id);
        const own = event?.project_id === item.project_id ? event : null;
        if (now - new Date(item.created_at) > TOO_OLD_MS) failure = "Too old by the time it was read.";
        else {
          counts.started += await startRuns(sb, item, own);
          counts.enrolled += await enrolFromEvent(sb, item, own, { now });
          counts.followers += await tellFollowers(sb, item, own, { now });
        }
      } catch (e) {
        console.error("[automations.read]", item.id, e);
        // Left for the next run until it has failed five times.
        if (item.attempts < 5) continue;
        failure = String(e?.message || "It couldn't be read.").slice(0, 300);
      }
      await sb.from("automation_events").update({ processed_at: new Date().toISOString(), lease_until: null, error: failure }).eq("id", item.id);
      counts.noted += 1;
    }
    if (items.length < 50) break;
  }
  const left = Math.max(5_000, budgetMs / 4);
  return { ok: true, ...counts, runs: await advanceRuns(sb, { now, budgetMs: left }), steps: await advanceEnrolments(sb, { now, budgetMs: left }) };
}

// Clock-based triggers and date sequences.
export async function planAutomations({ now = new Date() } = {}) {
  const sb = adminClient();
  return sb ? { ok: true, noted: await planTimedWorkflows(sb, { now }), enrolled: await planDateSequences(sb, { now }) } : NO_KEY;
}

export async function trimAutomations() {
  const sb = adminClient();
  if (!sb) return NO_KEY;
  const { data, error } = await sb.rpc("trim_automations");
  return error ? { ok: false, error: error.message } : { ok: true, trimmed: data };
}
