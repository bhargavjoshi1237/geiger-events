import { answerCampaign, campaignAudience } from "@/lib/campaigns/campaign_app";
import { guestBaseUrl } from "@/lib/guest_emails/runner";

// Who should get a campaign made here, asked by Geiger Campaign right before it sends. Needs the shared secret.
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request) {
  return answerCampaign(request, "audience", (sb, body) => campaignAudience(sb, body, { baseUrl: guestBaseUrl(request) }));
}
