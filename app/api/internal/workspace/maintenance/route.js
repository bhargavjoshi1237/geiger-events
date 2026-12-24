import { runWorkspaceMaintenance } from "@/lib/jobs/workspace";
import { withCronAuth } from "@/lib/net/cron_auth";

// Workspace upkeep on request; the scheduler runs it daily through /api/internal/jobs.
export const runtime = "nodejs";
export const maxDuration = 60;

const handle = (request) => withCronAuth(request, runWorkspaceMaintenance);

export { handle as GET, handle as POST };
