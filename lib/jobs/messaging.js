import { adminClient } from "@/lib/supabase/admin";

const NO_KEY = { ok: false, error: "The service role key isn't set." };

export async function runCampaigns({ now, budgetMs }) {
  const sb = adminClient();
  return sb ? import("@/lib/campaigns/server").then((m) => m.advanceCampaigns(sb, { now, budgetMs })) : NO_KEY;
}
