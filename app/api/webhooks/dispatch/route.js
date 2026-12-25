import { dispatchDueWebhooks } from "@/lib/jobs/webhooks";
import { withCronAuth } from "@/lib/net/cron_auth";

// Sends due webhooks on request. The scheduler does this every minute through /api/internal/jobs; this stays for a manual push.
export const maxDuration = 60;

const handle = (request) => withCronAuth(request, () => dispatchDueWebhooks({ budgetMs: 45_000 }));

export { handle as GET, handle as POST };
