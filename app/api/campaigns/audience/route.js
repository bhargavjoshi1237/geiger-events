import { previewAudience } from "@/lib/campaigns/server";
import { readJson, UUID, withStaff } from "@/lib/messaging/guard";

const id = (v) => (UUID.test(String(v || "")) ? v : null);

// POST { projectId, channel, type, audience, segmentId, eventId } — who a campaign would reach right now, and why others are left out.
export async function POST(request) {
  const body = await readJson(request);
  return withStaff(request, body.projectId, "events.campaigns.view", ({ sb, projectId }) =>
    previewAudience(sb, {
      projectId,
      channel: ["email", "sms", "whatsapp", "push"].includes(body.channel) ? body.channel : "email",
      type: String(body.type || ""),
      audience: {
        source: ["contacts", "event", "followers"].includes(body.audience?.source) ? body.audience.source : "contacts",
        eventId: id(body.audience?.eventId),
        guests: String(body.audience?.guests || "going"),
        ...(typeof body.audience?.consentOnly === "boolean" ? { consentOnly: body.audience.consentOnly } : {}),
      },
      segmentId: id(body.segmentId),
      eventId: id(body.eventId),
    }));
}
