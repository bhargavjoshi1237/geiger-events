import { cleanCustomerId } from "@/lib/advertising/google";
import { cleanAccountId } from "@/lib/advertising/meta";
import { PLATFORMS, syncAccount } from "@/lib/advertising/sync";
import { isSecretsConfigured } from "@/lib/connections/secrets";
import { deleteConnection, saveConnection } from "@/lib/connections/store";
import { readJson, withStaff } from "@/lib/messaging/guard";
import { ApiError } from "@/lib/staff_access/errors";

export const maxDuration = 60;

const refuse = (message) => new ApiError("invalid_request", 400, message);
const text = (value, max = 1000) => String(value || "").trim().slice(0, max);
const platformOf = (value) => {
  if (!Object.hasOwn(PLATFORMS, String(value))) throw refuse("Choose Meta Ads or Google Ads.");
  return value;
};

const READ = {
  meta_ads: (body) => {
    const creds = { token: text(body.token), accountId: cleanAccountId(body.accountId) };
    if (!creds.accountId) throw refuse("The ad account ID is the number after act_ in Meta Ads Manager.");
    if (creds.token.length < 40 || /\s/.test(creds.token)) throw refuse("Paste the whole access token.");
    return { creds, end: creds.accountId.slice(-4) };
  },
  google_ads: (body) => {
    const creds = { clientId: text(body.clientId, 200), clientSecret: text(body.clientSecret, 200), refreshToken: text(body.refreshToken), customerId: cleanCustomerId(body.customerId), managerId: cleanCustomerId(body.managerId) };
    if (!creds.customerId) throw refuse("The customer ID has 10 digits, like 123-456-7890.");
    if (text(body.managerId) && !creds.managerId) throw refuse("The manager account ID has 10 digits, like 123-456-7890.");
    if (!creds.clientId || !creds.clientSecret || !creds.refreshToken) throw refuse("Fill in the client ID, client secret and refresh token.");
    return { creds, end: creds.customerId.slice(-4) };
  },
};

// POST { projectId, platform, …credentials } — checks them with the platform, keeps them encrypted, then reads the last 90 days.
export async function POST(request) {
  const body = await readJson(request);
  return withStaff(request, body.projectId, "events.settings.manage", async ({ sb, projectId, userId }) => {
    const platform = platformOf(body.platform);
    if (!isSecretsConfigured()) throw new ApiError("unavailable", 503, "This server can't store credentials yet. GEIGER_SECRETS_KEY has to be set first.");
    const { creds, end } = READ[platform](body);
    const account = await PLATFORMS[platform].check(creds);
    if (!account.ok) throw refuse(account.error);
    // Another account's figures must not stay under the new one's name.
    const { data: old } = await sb.from("connections").select("info").eq("project_id", projectId).eq("kind", platform).maybeSingle();
    if (old && old.info?.accountEnd !== end) await clearFigures(sb, projectId, platform);
    await saveConnection(sb, { projectId, kind: platform, userId, credentials: creds, info: { ...account.info, accountEnd: end } });
    const synced = await syncAccount(sb, projectId, platform);
    return { ok: true, synced: synced.ok, message: synced.ok ? "" : synced.error };
  });
}

async function clearFigures(sb, projectId, platform) {
  for (const table of ["ad_daily", "ad_campaigns"]) {
    const { error } = await sb.from(table).delete().eq("project_id", projectId).eq("platform", platform);
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

// PUT { projectId, platform } — reads the latest figures now.
export async function PUT(request) {
  const body = await readJson(request);
  return withStaff(request, body.projectId, "events.advertising.view", async ({ sb, projectId }) => {
    const result = await syncAccount(sb, projectId, platformOf(body.platform));
    if (!result.ok) throw refuse(result.error);
    return { ok: true, campaigns: result.campaigns };
  });
}

// DELETE { projectId, platform } — forgets the credentials. Figures already read stay.
export async function DELETE(request) {
  const body = await readJson(request);
  return withStaff(request, body.projectId, "events.settings.manage", async ({ sb, projectId }) => {
    await deleteConnection(sb, projectId, platformOf(body.platform));
    return { ok: true };
  });
}
