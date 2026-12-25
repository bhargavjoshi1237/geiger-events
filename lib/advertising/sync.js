import { loadConnection } from "@/lib/connections/store";
import { notifyWorkflowMessage } from "@/lib/notifications/server";
import { adminClient } from "@/lib/supabase/admin";

import { budgetTarget, periodStart } from "./budgets.js";
import { checkGoogle, readGoogle, setGoogleStatus } from "./google.js";
import { checkMeta, readMeta, setMetaStatus } from "./meta.js";

export const PLATFORMS = {
  meta_ads: { name: "Meta Ads", check: checkMeta, read: readMeta, setStatus: setMetaStatus },
  google_ads: { name: "Google Ads", check: checkGoogle, read: readGoogle, setStatus: setGoogleStatus },
};
const HOUR = 3_600_000;
const CHUNK = 500;

async function rows(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}
const dayOf = (at) => at.toISOString().slice(0, 10);

// Brings one account's campaigns and daily figures up to date. Running it twice writes the same rows.
export async function syncAccount(sb, projectId, platform, { now = new Date(), fetcher } = {}) {
  const connection = await loadConnection(sb, projectId, platform);
  if (!connection) return { ok: false, error: "That account isn't connected." };
  // The first time goes back 90 days. After that the last week is read again, because platforms still correct those days.
  const back = connection.info.syncedAt ? Math.min(90, Math.ceil((now - new Date(connection.info.syncedAt)) / (24 * HOUR)) + 7) : 90;
  const result = await PLATFORMS[platform].read(connection.credentials, { since: dayOf(new Date(now.getTime() - back * 24 * HOUR)), until: dayOf(new Date(now.getTime() + 14 * HOUR)), fetcher });
  const patch = result.ok ? { status: "connected", last_error: null, info: { ...connection.info, syncedAt: now.toISOString() } } : { status: result.busy ? connection.status : "error", last_error: result.error };
  if (result.ok) {
    const own = { project_id: projectId, platform };
    const campaigns = result.campaigns.map((c) => ({ ...own, ...c, synced_at: now.toISOString() }));
    const days = [...new Map(result.days.map((d) => [`${d.external_id}:${d.day}`, { ...own, ...d }])).values()];
    for (let i = 0; i < campaigns.length; i += CHUNK) await rows(sb.from("ad_campaigns").upsert(campaigns.slice(i, i + CHUNK), { onConflict: "project_id,platform,external_id" }), "campaigns");
    for (let i = 0; i < days.length; i += CHUNK) await rows(sb.from("ad_daily").upsert(days.slice(i, i + CHUNK), { onConflict: "project_id,platform,external_id,day" }), "days");
    // No longer listed by the platform, so it was removed there.
    await rows(sb.from("ad_campaigns").update({ status: "ended" }).eq("project_id", projectId).eq("platform", platform).lt("synced_at", now.toISOString()), "ended");
  }
  await rows(sb.from("connections").update({ ...patch, checked_at: now.toISOString() }).eq("project_id", projectId).eq("kind", platform), "connection");
  return result.ok ? { ok: true, campaigns: result.campaigns.length } : { ok: false, error: result.error };
}

// Tells the team once per period when a budget is nearly or fully spent. It never stops an ad by itself.
export async function checkBudgets(sb, projectId, { now = new Date() } = {}) {
  const budgets = await rows(sb.from("advertising_records").select("id,name,config").eq("project_id", projectId).eq("module", "budget").eq("status", "Active").is("deleted_at", null).limit(200), "budgets");
  for (const budget of budgets || []) {
    const amount = Number(budget.config?.amount) || 0;
    if (!(amount > 0) || !PLATFORMS[budget.config?.platform]) continue;
    const from = periodStart(budget.config.period, now);
    const totals = await rows(sb.rpc("ad_totals", { p_project: projectId, p_from: from }), "totals");
    const spent = budgetTarget(budget, totals || []);
    const level = spent >= amount ? 100 : spent >= amount * 0.8 ? 80 : 0;
    if (level) await notifyWorkflowMessage({ projectId, workflowName: "Budgets", message: level === 100 ? `"${budget.name}" is fully spent. Its ads are still running.` : `"${budget.name}" is 80% spent.`, key: `budget:${budget.id}:${from || "all"}:${level}` });
  }
}

// Every hour: each connected account, the one waiting longest first.
export async function syncAds({ now = new Date(), budgetMs = 40_000 } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const until = Date.now() + budgetMs - 10_000;
  const due = await rows(sb.from("connections").select("project_id,kind").in("kind", Object.keys(PLATFORMS)).lt("checked_at", new Date(now.getTime() - 50 * 60_000).toISOString()).order("checked_at").limit(200), "accounts");
  const counts = { synced: 0, failed: 0 };
  const projects = new Set();
  for (const { project_id: projectId, kind } of due || []) {
    if (Date.now() > until) break;
    try {
      const res = await syncAccount(sb, projectId, kind, { now });
      counts[res.ok ? "synced" : "failed"] += 1;
      if (res.ok) projects.add(projectId);
    } catch (e) {
      counts.failed += 1;
      console.error("[ads.sync]", kind, e);
    }
  }
  for (const projectId of projects) await checkBudgets(sb, projectId, { now }).catch((e) => console.error("[ads.budgets]", e));
  await sb.rpc("trim_links");
  return { ok: true, ...counts };
}
