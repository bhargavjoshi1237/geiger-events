import { PLATFORMS } from "@/lib/advertising/sync";
import { loadConnection } from "@/lib/connections/store";
import { readJson, withStaff } from "@/lib/messaging/guard";
import { ApiError } from "@/lib/staff_access/errors";

// POST { projectId, platform, externalId, status: active | paused } — pauses or resumes a campaign in the customer's own ad account.
export async function POST(request) {
  const body = await readJson(request);
  return withStaff(request, body.projectId, "events.advertising.view", async ({ sb, projectId }) => {
    const { platform, status } = body;
    const externalId = String(body.externalId || "");
    if (!Object.hasOwn(PLATFORMS, String(platform)) || !["active", "paused"].includes(status) || !/^\d{1,25}$/.test(externalId)) throw new ApiError("invalid_request", 400, "That campaign or status isn't valid.");
    const { data: known, error } = await sb.from("ad_campaigns").select("status").eq("project_id", projectId).eq("platform", platform).eq("external_id", externalId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!known) throw new ApiError("not_found", 404, "That campaign isn't in the connected account.");
    const connection = await loadConnection(sb, projectId, platform);
    if (!connection) throw new ApiError("not_found", 404, `Connect ${PLATFORMS[platform].name} first.`);
    const result = await PLATFORMS[platform].setStatus(connection.credentials, externalId, status);
    if (!result.ok) throw new ApiError("invalid_request", 400, result.error);
    const { error: saveError } = await sb.from("ad_campaigns").update({ status }).eq("project_id", projectId).eq("platform", platform).eq("external_id", externalId);
    if (saveError) console.error("[ads.status]", saveError.message);
    return { ok: true, status };
  });
}
