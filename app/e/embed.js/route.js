import { embedScript } from "@/lib/events/embed";
import { publicEventUrl } from "@/lib/events/public_url";

export const dynamic = "force-static";

// The script websites paste to show an event widget.
export function GET() {
  return new Response(embedScript(publicEventUrl("").replace(/\/$/, "")), {
    headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400", "Access-Control-Allow-Origin": "*" },
  });
}
