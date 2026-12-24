import { campaignModel, previewAudience } from "@/lib/campaigns/server";
import { withControl } from "@/lib/control/http";
import { segmentName } from "@/lib/control/ops/recipients";
import { OPS_PERMISSIONS, ownedScope } from "@/lib/control/ops/scope";
import { campaignView } from "@/lib/control/ops/views";
import { ApiError } from "@/lib/staff_access/errors";
import { adminClient } from "@/lib/supabase/admin";

// GET — one campaign, who it targets, and how many people it would really reach right now.
export async function GET(request, { params }) {
  const { campaignId } = await params;
  return withControl(request, async (ctx) => {
    const scope = await ownedScope(ctx, { table: "campaigns", id: campaignId, permission: OPS_PERMISSIONS.campaigns, notFound: "Campaign not found." });
    const sb = adminClient();
    if (!sb) throw new ApiError("service_unavailable", 503, "This service is unavailable.");
    const [audience, preview] = await Promise.all([segmentName(scope.db, scope.row.segment_id), previewAudience(sb, campaignModel(scope.row))]);
    return { campaign: campaignView(scope.row), audience, estimate: preview.willGet };
  });
}
