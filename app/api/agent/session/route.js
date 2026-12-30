import { openSession } from "@/lib/agent/session";
import { withControl } from "@/lib/control/http";
import { readJson } from "@/lib/control/scope";

// POST { eventId, sessionId?, resume?, modelId? }: opens one of the person's chats about an event, or starts one.
export async function POST(request) {
  return withControl(request, async (ctx) => openSession(ctx, await readJson(request)));
}
