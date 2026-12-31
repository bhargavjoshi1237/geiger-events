import { withCronSecret } from "@/lib/push/server/internal";
import { runDue } from "@/lib/waitlist/serve";

export const maxDuration = 60;

// Called by the database every minute that a waiting list has something to do.
export const POST = (request) => withCronSecret(request, () => runDue());
export const GET = POST;
