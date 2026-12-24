import { UUID } from "@/lib/messaging/guard";
import { adminClient } from "@/lib/supabase/admin";

const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

// The picture that says an email was opened. It answers the same whatever the id is.
export async function GET(_request, { params }) {
  const { id } = await params;
  const sb = UUID.test(id) ? adminClient() : null;
  if (sb) {
    const { error } = await sb.from("message_sends").update({ opened_at: new Date().toISOString() }).eq("id", id).eq("channel", "email").is("opened_at", null);
    if (error) console.error("[messaging.open]", error.message);
  }
  return new Response(PIXEL, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0", "Content-Length": String(PIXEL.length) } });
}
