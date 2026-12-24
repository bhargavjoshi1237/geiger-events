"use client";

import { budgetTarget, periodStart } from "@/lib/advertising/budgets";

import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { makeRecordsApi, normalizeRecord } from "./records";

// Ad campaigns and budgets (events.advertising_records), tracked links, and the figures read from connected ad accounts.
const base = makeRecordsApi("advertising_records");

async function read(label, run) {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data, error } = await run(createClient());
    if (error) throw new Error(error.message);
    return data ?? [];
  } catch (e) {
    console.error(`[advertising.${label}]`, e.message);
    return null;
  }
}

const daysAgo = (days) => (days ? new Date(Date.now() - days * 86400000).toISOString() : null);

// link id -> { clicks, orders, registrations, revenue, currency }
export async function linkStats(projectId, days = 0) {
  const rows = await read("linkStats", (sb) => sb.rpc("link_stats", { p_project: projectId, p_from: daysAgo(days) }));
  return rows && Object.fromEntries(rows.map((r) => [r.link_id, { clicks: Number(r.clicks), orders: Number(r.orders), registrations: Number(r.registrations), revenue: Number(r.revenue), currency: r.currency }]));
}

export const listLinks = (projectId) => read("links", (sb) => sb.from("tracked_links").select("id,event_id,ad_campaign_id,code,name,source,medium,created_at").eq("project_id", projectId).is("deleted_at", null).order("created_at", { ascending: false }).limit(1000));
export const createLink = (link) => read("createLink", (sb) => sb.from("tracked_links").insert(link).select("id,event_id,ad_campaign_id,code,name,source,medium,created_at").single());
export const removeLink = async (id) => (await read("removeLink", (sb) => sb.from("tracked_links").update({ deleted_at: new Date().toISOString() }).eq("id", id))) !== null;

export const adCampaigns = (projectId) => read("campaigns", (sb) => sb.from("ad_campaigns").select("platform,external_id,name,status,note,objective,synced_at").eq("project_id", projectId).order("name").limit(1000));
export const adTotals = async (projectId, from = null) => {
  const rows = await read("totals", (sb) => sb.rpc("ad_totals", { p_project: projectId, p_from: from }));
  return rows && rows.map((r) => ({ ...r, spend: Number(r.spend), impressions: Number(r.impressions), clicks: Number(r.clicks), conversions: Number(r.conversions) }));
};
export const totalsSince = (projectId, days) => adTotals(projectId, daysAgo(days)?.slice(0, 10) || null);

export const adAccounts = (projectId) => read("accounts", (sb) => sb.from("connections").select("kind,status,info,last_error,checked_at").eq("project_id", projectId).in("kind", ["meta_ads", "google_ads"]));

export const addUp = (list) => list.reduce((t, r) => ({ spend: t.spend + (r.spend || 0), impressions: t.impressions + (r.impressions || 0), clicks: t.clicks + (r.clicks || 0), conversions: t.conversions + (r.conversions || 0) }), { spend: 0, impressions: 0, clicks: 0, conversions: 0 });
// Orders and sign-ups over several links; money is kept apart per currency.
export function addLinks(stats) {
  const out = { clicks: 0, orders: 0, registrations: 0, revenue: {} };
  for (const s of stats.filter(Boolean)) {
    out.clicks += s.clicks;
    out.orders += s.orders;
    out.registrations += s.registrations;
    if (s.revenue) out.revenue[s.currency] = (out.revenue[s.currency] || 0) + s.revenue;
  }
  return out;
}

async function listCampaigns(projectId) {
  const [records, platform, totals, links, stats, accounts] = await Promise.all([base.list(projectId, "campaign"), adCampaigns(projectId), adTotals(projectId), listLinks(projectId), linkStats(projectId), adAccounts(projectId)]);
  if (!records || !platform || !totals || !links || !stats || !accounts) return null;
  return records.map((r) => {
    const { platform: kind, externalId } = r.config;
    const live = platform.find((c) => c.platform === kind && c.external_id === externalId) || null;
    const figures = live && (totals.find((t) => t.platform === kind && t.external_id === externalId) || addUp([]));
    return { ...r, live, figures, currency: accounts.find((a) => a.kind === kind)?.info?.currency || "", sales: addLinks(links.filter((l) => l.ad_campaign_id === r.id).map((l) => stats[l.id])) };
  });
}

async function listBudgets(projectId) {
  const [records, accounts] = await Promise.all([base.list(projectId, "budget"), adAccounts(projectId)]);
  if (!records || !accounts) return null;
  const starts = [...new Set(records.map((r) => periodStart(r.config.period)))];
  const totals = new Map(await Promise.all(starts.map(async (from) => [from, await adTotals(projectId, from)])));
  if ([...totals.values()].includes(null)) return null;
  return records.map((r) => {
    const account = accounts.find((a) => a.kind === r.config.platform);
    return { ...r, connected: Boolean(account), currency: account?.info?.currency || "", spent: account ? budgetTarget(r, totals.get(periodStart(r.config.period))) : Number(r.config.spent) || 0 };
  });
}

export const advertisingApi = {
  ...base,
  list: (projectId, module) => (module === "campaign" ? listCampaigns(projectId) : module === "budget" ? listBudgets(projectId) : base.list(projectId, module)),
};

export { normalizeRecord };
