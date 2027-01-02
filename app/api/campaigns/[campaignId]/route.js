import { runCampaignAction } from "@/lib/campaigns/server";
import { loadOwned, readJson, staffEmail, withStaff } from "@/lib/messaging/guard";
import { kickMessages } from "@/lib/messaging/kick";
import { normalizeCampaign } from "@/lib/supabase/campaign_model";

export const maxDuration = 60;

// POST { action: send | schedule | unschedule | pause | resume | stop | retry | draft | test, schedule? } — the campaign editor's buttons.
export async function POST(request, { params }) {
  const { campaignId } = await params;
  let row;
  return withStaff(request, async (sb) => (row = await loadOwned(sb, "campaigns", campaignId, "That campaign wasn't found.")).project_id, "events.campaigns.view", async ({ sb, userId }) => {
    const body = await readJson(request);
    const result = await runCampaignAction(sb, row, String(body.action || ""), {
      schedule: body.schedule && typeof body.schedule === "object" ? body.schedule : {},
      userId,
      userEmail: body.action === "test" ? await staffEmail(sb, userId) : "",
      request,
    });
    if (result.kick) kickMessages(request);
    return { campaign: normalizeCampaign(result.campaign), ...(result.test ? { test: result.test } : {}) };
  });
}
