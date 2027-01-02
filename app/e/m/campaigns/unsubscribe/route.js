import { answerCampaign, campaignOptouts } from "@/lib/campaigns/campaign_app";

// Keeps opt-outs the same here and in Geiger Campaign: it asks who said no, and passes on who did. Needs the shared secret.
export const runtime = "nodejs";

export async function POST(request) {
  return answerCampaign(request, "unsubscribe", campaignOptouts);
}
