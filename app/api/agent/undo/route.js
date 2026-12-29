import { undoCalls } from "@/lib/agent/run";
import { withControl } from "@/lib/control/http";
import { readJson } from "@/lib/control/scope";

// POST { eventId, sessionId, changeIds }: takes changes back, leaving anything edited since.
export async function POST(request) {
  return withControl(request, async (ctx) => undoCalls(ctx, await readJson(request)));
}
