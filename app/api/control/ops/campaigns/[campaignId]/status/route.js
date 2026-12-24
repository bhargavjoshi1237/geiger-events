import { campaignModel, previewAudience, runCampaignAction } from "@/lib/campaigns/server";
import { withControl } from "@/lib/control/http";
import { segmentName } from "@/lib/control/ops/recipients";
import { OPS_PERMISSIONS, ownedScope } from "@/lib/control/ops/scope";
import { campaignView } from "@/lib/control/ops/views";
import { readJson } from "@/lib/control/scope";
import { kickMessages } from "@/lib/messaging/kick";
import { ApiError } from "@/lib/staff_access/errors";
import { adminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

const ACTIONS = new Set(["send", "schedule", "unschedule", "draft", "pause", "resume", "stop"]);

// POST { action: send | schedule | unschedule | draft | pause | resume | stop, scheduledAt? } — the same buttons, the same sending as the dashboard.
export async function POST(request, { params }) {
  const { campaignId } = await params;
  return withControl(request, async (ctx) => {
    const body = await readJson(request);
    const scope = await ownedScope(ctx, { table: "campaigns", id: campaignId, permission: OPS_PERMISSIONS.campaigns, notFound: "Campaign not found." });
    if (!ACTIONS.has(body.action)) throw new ApiError("invalid_request", 400, "Unknown action.");
    const sb = adminClient();
    if (!sb) throw new ApiError("service_unavailable", 503, "This service is unavailable.");
    const result = await runCampaignAction(sb, scope.row, body.action, {
      schedule: body.action === "schedule" ? { mode: "at", at: body.scheduledAt } : {},
      userId: scope.principal.id,
      request,
    });
    if (result.kick) kickMessages(request);
    const [audience, preview] = await Promise.all([segmentName(scope.db, result.campaign.segment_id), previewAudience(sb, campaignModel(result.campaign))]);
    return { campaign: campaignView(result.campaign), audience, estimate: preview.willGet };
  });
}
