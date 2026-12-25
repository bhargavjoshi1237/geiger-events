import { planGuestEmails } from "@/lib/guest_emails/plan";
import { withCronAuth } from "@/lib/net/cron_auth";

// Queues reminders and event alerts that have come due; pg_cron calls it every ten minutes.
export const maxDuration = 60;

const handle = (request) => withCronAuth(request, () => planGuestEmails({ request }));

export { handle as GET, handle as POST };
