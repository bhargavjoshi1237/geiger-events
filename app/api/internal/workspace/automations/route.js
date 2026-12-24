import { runWorkspaceAutomations } from "@/lib/jobs/workspace";
import { withCronAuth } from "@/lib/net/cron_auth";

// Due event workspace automations on request; the scheduler runs them every minute through /api/internal/jobs.
export const runtime = "nodejs";
export const maxDuration = 60;

const handle = (request) => withCronAuth(request, () => runWorkspaceAutomations({ budgetMs: 45_000 }));

export { handle as GET, handle as POST };
