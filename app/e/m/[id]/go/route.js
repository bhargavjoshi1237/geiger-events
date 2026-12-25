import { UUID } from "@/lib/messaging/guard";
import { adminClient } from "@/lib/supabase/admin";

const gone = () => new Response("This link isn't valid any more.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

// Counts a click and passes the person on. Only addresses saved with the message are followed, so this can't be used to redirect anywhere else.
export async function GET(request, { params }) {
  const { id } = await params;
  const sb = UUID.test(id) ? adminClient() : null;
  if (!sb) return gone();
  const { data: send } = await sb.from("message_sends").select("links,opened_at,clicked_at").eq("id", id).maybeSingle();
  const to = send?.links?.[Number(new URL(request.url).searchParams.get("l"))];
  if (typeof to !== "string" || !/^https?:\/\//i.test(to)) return gone();
  if (!send.clicked_at) {
    const at = new Date().toISOString();
    const { error } = await sb.from("message_sends").update({ clicked_at: at, opened_at: send.opened_at || at }).eq("id", id);
    if (error) console.error("[messaging.click]", error.message);
  }
  return new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
