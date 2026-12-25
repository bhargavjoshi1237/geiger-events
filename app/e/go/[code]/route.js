import { isPerson } from "@/lib/advertising/attribution";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { adminClient } from "@/lib/supabase/admin";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
const to = (path) => new Response(null, { status: 302, headers: { Location: `${BASE}${path}`, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

// GET /e/go/<code> — a tracked link: counts the click and opens its event page. It can only lead to one of our own event pages.
export async function GET(request, { params }) {
  const { code } = await params;
  const sb = adminClient();
  if (!sb || !/^[0-9a-f]{12}$/.test(code)) return to("/e/discover");
  const { data: link, error } = await sb.from("tracked_links").select("id,event_id,name,source,medium").eq("code", code).is("deleted_at", null).maybeSingle();
  if (error) console.error("[links.open]", error.message);
  if (!link) return to("/e/discover");
  const query = new URLSearchParams(Object.entries({ utm_source: link.source, utm_medium: link.medium, utm_campaign: link.name }).filter(([, v]) => v));
  // Past the limit the person still gets to the page; only the count stops.
  if (isPerson(request) && (await allowHit(sb, `go:${link.id}:${callerKey(request)}`, 60, 600))) {
    const { data: visit, error: visitError } = await sb.from("link_visits").insert({ link_id: link.id }).select("id").single();
    if (visitError) console.error("[links.visit]", visitError.message);
    if (visit) query.set("via", visit.id);
  }
  return to(`/e/${link.event_id}${query.size ? `?${query}` : ""}`);
}
