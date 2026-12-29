import { materialUpload } from "@/lib/agent/session";
import { withControl } from "@/lib/control/http";
import { readJson } from "@/lib/control/scope";

// POST { eventId, sessionId, name, type, size }: a one-time address to upload a poster or document to.
export async function POST(request) {
  return withControl(request, async (ctx) => materialUpload(ctx, await readJson(request)));
}
