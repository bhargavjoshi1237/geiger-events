import { after } from "next/server";

import { SENDING_ON } from "@/lib/campaigns/sending";
import { adminClient } from "@/lib/supabase/admin";

// Starts sending as soon as the answer has gone back, instead of waiting for the next minute. The scheduler finishes whatever is left.
export function kickMessages(request) {
  if (!SENDING_ON) return;
  after(async () => {
    try {
      const [{ advanceCampaigns }, { runMessages }] = await Promise.all([import("@/lib/campaigns/server"), import("./sender.js")]);
      const sb = adminClient();
      if (!sb) return;
      await advanceCampaigns(sb, { budgetMs: 20_000 });
      await runMessages({ request, budgetMs: 25_000 });
      await sb.rpc("finish_campaigns");
    } catch (e) {
      console.error("[messaging.kick]", e);
    }
  });
}
