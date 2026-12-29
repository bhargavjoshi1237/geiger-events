import { agentStatus } from "@/lib/agent/session";
import { withControl } from "@/lib/control/http";

// GET ?projectId=: { ready, credits }. Never an error for someone signed in.
export async function GET(request) {
  return withControl(request, (ctx) => agentStatus(ctx, new URL(request.url).searchParams.get("projectId")));
}
