import { versionOf } from "@/lib/agent/run";
import { withControl } from "@/lib/control/http";
import { readJson } from "@/lib/control/scope";

// POST { eventId, sessionId, changeIds, name }: keeps the event as a version, without these changes.
export async function POST(request) {
  return withControl(request, async (ctx) => versionOf(ctx, await readJson(request)));
}
