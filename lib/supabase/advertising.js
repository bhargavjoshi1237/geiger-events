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

// What the last load found. Records look themselves up here, so a changed or copied one never shows another's figures.
const NO_SALES = addLinks([]);
const PERIODS = ["Daily", "Weekly", "Monthly", "Lifetime"];
let book = { accounts: [], campaigns: [], totals: new Map(), sales: {} };

export const platformCampaigns = (platform) => book.campaigns.filter((c) => c.platform === platform);
export const salesOf = (record) => book.sales[record.id] || NO_SALES;
const accountOf = (platform) => book.accounts.find((a) => a.kind === platform) || null;

// The campaign in the connected account that a record is linked to, with what it did so far; null when there is none.
export function liveCampaign({ config }) {
  const same = (c) => c.platform === config.platform && c.external_id === config.externalId;
  const campaign = config.externalId && book.campaigns.find(same);
  return campaign ? { ...campaign, figures: (book.totals.get(null) || []).find(same) || addUp([]), currency: accountOf(config.platform)?.info?.currency || "" } : null;
}
export function budgetState(record) {
  const account = accountOf(record.config.platform);
  if (!account) return { connected: false, currency: "", spent: Number(record.config.spent) || 0 };
  return { connected: true, currency: account.info?.currency || "", spent: budgetTarget(record, book.totals.get(periodStart(record.config.period)) || []) };
}
export function noteStatus({ platform, external_id: id }, status) {
  book = { ...book, campaigns: book.campaigns.map((c) => (c.platform === platform && c.external_id === id ? { ...c, status } : c)) };
}

async function listCampaigns(projectId) {
  const [records, campaigns, totals, links, stats, accounts] = await Promise.all([base.list(projectId, "campaign"), adCampaigns(projectId), adTotals(projectId), listLinks(projectId), linkStats(projectId), adAccounts(projectId)]);
  if (!records || !campaigns || !totals || !links || !stats || !accounts) return null;
  book = { accounts, campaigns, totals: new Map([[null, totals]]), sales: Object.fromEntries(records.map((r) => [r.id, addLinks(links.filter((l) => l.ad_campaign_id === r.id).map((l) => stats[l.id]))])) };
  return records;
}

async function listBudgets(projectId) {
  const starts = [...new Set(PERIODS.map((p) => periodStart(p)))];
  const [records, campaigns, accounts, ...totals] = await Promise.all([base.list(projectId, "budget"), adCampaigns(projectId), adAccounts(projectId), ...starts.map((from) => adTotals(projectId, from))]);
  if (!records || !campaigns || !accounts || totals.includes(null)) return null;
  book = { accounts, campaigns, totals: new Map(starts.map((from, i) => [from, totals[i]])), sales: {} };
  return records;
}

export const advertisingApi = {
  ...base,
  list: (projectId, module) => (module === "campaign" ? listCampaigns(projectId) : module === "budget" ? listBudgets(projectId) : base.list(projectId, module)),
};

export { normalizeRecord };
