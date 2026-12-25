import { JOBS } from "@/lib/jobs/registry";
import { runDueJobs } from "@/lib/jobs/runner";
import { withCronAuth } from "@/lib/net/cron_auth";

// The one scheduled route: pg_cron calls it every minute (migration 202612240200) and Vercel once a day as a fallback.
export const runtime = "nodejs";
export const maxDuration = 60;

const handle = (request) => withCronAuth(request, () => runDueJobs(JOBS, { request }));

export { handle as GET, handle as POST };
