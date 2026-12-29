import { runCall } from "@/lib/agent/run";
import { withControl } from "@/lib/control/http";
import { readJson } from "@/lib/control/scope";

// POST { eventId, sessionId, turn, call: { id, name, input } }: runs one tool call. Sending the same call again is safe.
export async function POST(request) {
  return withControl(request, async (ctx) => runCall(ctx, await readJson(request)));
}
