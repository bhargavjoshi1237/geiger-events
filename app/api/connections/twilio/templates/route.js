import { loadConnection } from "@/lib/connections/store";
import { withStaff } from "@/lib/messaging/guard";
import { listTemplates } from "@/lib/messaging/twilio";
import { ApiError } from "@/lib/staff_access/errors";

// GET ?projectId= — the WhatsApp templates in the project's own Twilio account.
export async function GET(request) {
  return withStaff(request, new URL(request.url).searchParams.get("projectId"), "events.campaigns.view", async ({ sb, projectId }) => {
    const connection = await loadConnection(sb, projectId, "twilio");
    if (!connection) throw new ApiError("not_connected", 409, "Connect your Twilio account in SMS & WhatsApp settings first.");
    const result = await listTemplates(connection.credentials);
    if (!result.ok) throw new ApiError("upstream", 502, result.error);
    return { templates: result.templates };
  });
}
