import { callAds } from "./http.js";

// Meta Marketing API with the customer's own access token (a system user token from their own business).
// https://developers.facebook.com/docs/marketing-api/reference/ad-account
const API = "https://graph.facebook.com/v26.0";
const MAX_PAGES = 40;

const explain = (data, status) => {
  const e = data?.error;
  if (!e) return "";
  if (e.code === 190 || status === 401) return "Meta says the access token has expired or isn't valid. Make a new one and connect again.";
  if ([10, 200, 294].includes(e.code)) return "This token may not do that. It needs ads_read to show figures and ads_management to pause or resume.";
  return `Meta says: ${e.error_user_msg || e.message}`;
};
const call = (path, { token, fetcher, method, body }) => callAds(path.startsWith("https://") ? path : `${API}${path}`, { method, fetcher, explain, body, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) } });

export const cleanAccountId = (value) => {
  const id = String(value || "").trim().replace(/^act_/i, "");
  return /^\d{5,20}$/.test(id) ? id : "";
};

async function pages(path, ctx) {
  const rows = [];
  let next = path;
  for (let i = 0; next && i < MAX_PAGES; i += 1) {
    const res = await call(next, ctx);
    if (!res.ok) return res;
    rows.push(...(res.data.data || []));
    // The next page's address carries on only on Meta's own host.
    next = String(res.data.paging?.next || "").startsWith("https://graph.facebook.com/") ? res.data.paging.next : "";
  }
  return { ok: true, rows };
}

export async function checkMeta({ token, accountId }, { fetcher } = {}) {
  const res = await call(`/act_${accountId}?fields=name,currency,timezone_name`, { token, fetcher });
  return res.ok ? { ok: true, info: { accountName: res.data.name || "", currency: res.data.currency || "", timezone: res.data.timezone_name || "" } } : res;
}

const STATUS = { ACTIVE: "active", PAUSED: "paused", ARCHIVED: "ended", DELETED: "ended" };
const NOTE = { WITH_ISSUES: "Meta reports a problem with it", IN_PROCESS: "Meta is still processing it" };
// People count several actions per purchase, so only the one Meta itself calls a purchase is taken.
const PURCHASE = ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"];

export const metaCampaign = (c) => ({ external_id: String(c.id), name: c.name || "", status: STATUS[c.effective_status] || STATUS[c.status] || "other", note: NOTE[c.effective_status] || "", objective: String(c.objective || "").replace(/^OUTCOME_/, "").toLowerCase() });
export function metaDay(row) {
  const bought = PURCHASE.map((type) => (row.actions || []).find((a) => a.action_type === type)).find(Boolean);
  return { external_id: String(row.campaign_id), day: row.date_start, spend: Number(row.spend) || 0, impressions: Number(row.impressions) || 0, clicks: Number(row.clicks) || 0, conversions: Number(bought?.value) || 0 };
}

export async function readMeta({ token, accountId }, { since, until, fetcher } = {}) {
  const ctx = { token, fetcher };
  const campaigns = await pages(`/act_${accountId}/campaigns?fields=id,name,status,effective_status,objective&limit=200`, ctx);
  if (!campaigns.ok) return campaigns;
  const range = encodeURIComponent(JSON.stringify({ since, until }));
  const days = await pages(`/act_${accountId}/insights?level=campaign&time_increment=1&time_range=${range}&fields=campaign_id,spend,impressions,clicks,actions&limit=500`, ctx);
  if (!days.ok) return days;
  return { ok: true, campaigns: campaigns.rows.map(metaCampaign), days: days.rows.map(metaDay) };
}

export async function setMetaStatus({ token }, externalId, status, { fetcher } = {}) {
  const res = await call(`/${externalId}`, { token, fetcher, method: "POST", body: JSON.stringify({ status: status === "active" ? "ACTIVE" : "PAUSED" }) });
  return res.ok && res.data.success === false ? { ok: false, error: "Meta didn't accept the change." } : res;
}
