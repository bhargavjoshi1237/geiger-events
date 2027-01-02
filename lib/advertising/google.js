import { callAds } from "./http.js";

// Google Ads API with the customer's own Google Cloud project: an OAuth client, a refresh token and the Google Ads API switched on there.
// Developer tokens were retired in September 2026; access now belongs to that project. https://developers.google.com/google-ads/api/rest/auth
const API = "https://googleads.googleapis.com/v26";
const TOKEN_URL = "https://www.googleapis.com/oauth2/v3/token";
const MAX_PAGES = 20;

export const cleanCustomerId = (value) => {
  const id = String(value || "").replace(/[\s-]/g, "");
  return /^\d{10}$/.test(id) ? id : "";
};

const explainToken = (data) => (["invalid_grant", "invalid_client", "unauthorized_client"].includes(data?.error) ? "Google refused the sign-in details. The refresh token may have expired, or belong to another client ID." : "");
export function explainAds(data) {
  // searchStream wraps its error in a list.
  const error = (Array.isArray(data) ? data[0] : data)?.error;
  const detail = error?.details?.flatMap((d) => d.errors || [])[0];
  const code = Object.values(detail?.errorCode || {})[0];
  if (code === "DEVELOPER_TOKEN_NOT_APPROVED") return "Your Google Cloud project only has test access to Google Ads. Apply for Explorer or Basic access in the Google Ads API overview page.";
  if (error?.status === "PERMISSION_DENIED") return `Google says this sign-in may not see that account. ${detail?.message || error.message || ""}`;
  return error ? `Google says: ${detail?.message || error.message}` : "";
}

async function tokenFor({ clientId, clientSecret, refreshToken }, fetcher) {
  const body = new URLSearchParams({ grant_type: "refresh_token", client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken });
  const res = await callAds(TOKEN_URL, { method: "POST", body, fetcher, explain: explainToken, headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  return res.ok && !res.data.access_token ? { ok: false, error: "Google didn't give an access token." } : res;
}

const post = (path, payload, creds, accessToken, fetcher) => callAds(`${API}/customers/${creds.customerId}/${path}`, {
  method: "POST", body: JSON.stringify(payload), fetcher, explain: explainAds,
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}`, ...(creds.managerId ? { "login-customer-id": creds.managerId } : {}) },
});

async function search(query, creds, accessToken, fetcher) {
  const rows = [];
  let pageToken;
  for (let i = 0; i < MAX_PAGES; i += 1) {
    const res = await post("googleAds:search", { query, ...(pageToken ? { pageToken } : {}) }, creds, accessToken, fetcher);
    if (!res.ok) return res;
    rows.push(...(res.data.results || []));
    pageToken = res.data.nextPageToken;
    if (!pageToken) break;
  }
  return { ok: true, rows };
}

export async function checkGoogle(creds, { fetcher } = {}) {
  const token = await tokenFor(creds, fetcher);
  if (!token.ok) return token;
  const res = await search("SELECT customer.descriptive_name, customer.currency_code, customer.time_zone, customer.manager FROM customer LIMIT 1", creds, token.data.access_token, fetcher);
  if (!res.ok) return res;
  const c = res.rows[0]?.customer || {};
  if (c.manager) return { ok: false, error: "That is a manager account. Enter the account that runs the ads, and put this one under manager account." };
  return { ok: true, info: { accountName: c.descriptiveName || "", currency: c.currencyCode || "", timezone: c.timeZone || "" } };
}

const STATUS = { ENABLED: "active", PAUSED: "paused", REMOVED: "ended" };
export const googleCampaign = ({ campaign: c }) => ({ external_id: String(c.id), name: c.name || "", status: STATUS[c.status] || "other", note: "", objective: String(c.advertisingChannelType || "").replace(/_/g, " ").toLowerCase() });
// Money comes in millionths, and long numbers come as text.
export const googleDay = ({ campaign, segments, metrics: m = {} }) => ({ external_id: String(campaign.id), day: segments.date, spend: Math.round(Number(m.costMicros || 0) / 10_000) / 100, impressions: Number(m.impressions) || 0, clicks: Number(m.clicks) || 0, conversions: Number(m.conversions) || 0 });

export async function readGoogle(creds, { since, until, fetcher } = {}) {
  const token = await tokenFor(creds, fetcher);
  if (!token.ok) return token;
  const access = token.data.access_token;
  const campaigns = await search("SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type FROM campaign WHERE campaign.status != 'REMOVED'", creds, access, fetcher);
  if (!campaigns.ok) return campaigns;
  const days = await search(`SELECT campaign.id, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions FROM campaign WHERE segments.date BETWEEN '${since}' AND '${until}'`, creds, access, fetcher);
  if (!days.ok) return days;
  return { ok: true, campaigns: campaigns.rows.map(googleCampaign), days: days.rows.map(googleDay) };
}

export async function setGoogleStatus(creds, externalId, status, { fetcher } = {}) {
  const token = await tokenFor(creds, fetcher);
  if (!token.ok) return token;
  return post("campaigns:mutate", { operations: [{ updateMask: "status", update: { resourceName: `customers/${creds.customerId}/campaigns/${externalId}`, status: status === "active" ? "ENABLED" : "PAUSED" } }] }, creds, token.data.access_token, fetcher);
}
