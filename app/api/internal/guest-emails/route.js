import { runGuestEmails } from "@/lib/guest_emails/runner";
import { withCronAuth } from "@/lib/net/cron_auth";

// Sends queued guest emails; pg_cron calls it every minute while something is due.
export const maxDuration = 60;

const handle = (request) => withCronAuth(request, () => runGuestEmails({ request }));

export { handle as GET, handle as POST };
