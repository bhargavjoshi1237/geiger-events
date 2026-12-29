import { openSession } from "@/lib/agent/session";
import { withControl } from "@/lib/control/http";
import { readJson } from "@/lib/control/scope";

// POST { eventId, resume, modelId? }: opens or resumes the person's conversation about an event.
export async function POST(request) {
  return withControl(request, async (ctx) => openSession(ctx, await readJson(request)));
}
