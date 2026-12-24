import { safeEqual } from "@/lib/api_webhooks/crypto";
import { adminClient } from "@/lib/supabase/admin";

const TYPES = new Set(["delivered", "bounced", "complained", "delayed"]);

// Delivery reports for our emails, passed on by Dash: { type, providerId, at, bounceType, reason }. Safe to receive twice.
export async function POST(request) {
  const secret = process.env.EVENTS_EMAIL_EVENTS_SECRET;
  if (!secret) return Response.json({ error: "Delivery reports aren't set up." }, { status: 503 });
  if (!safeEqual(request.headers.get("authorization") || "", `Bearer ${secret}`)) return Response.json({ error: "Unauthorized." }, { status: 401 });
  const event = await request.json().catch(() => null);
  if (!event?.providerId || !TYPES.has(event.type)) return Response.json({ error: "Not a delivery report." }, { status: 400 });
  const sb = adminClient();
  if (!sb) return Response.json({ error: "Not available." }, { status: 503 });
  if (event.type === "delayed") return Response.json({ ok: true });
  const at = new Date(event.at || Date.now());
  const { data, error } = await sb.rpc("message_event", {
    p_provider_id: String(event.providerId), p_type: event.type, p_at: (Number.isNaN(at.getTime()) ? new Date() : at).toISOString(), p_hard: event.bounceType === "hard", p_reason: event.reason ? String(event.reason) : null,
  });
  if (error) {
    console.error("[messaging.delivery]", error.message);
    return Response.json({ error: "Couldn't save it." }, { status: 500 });
  }
  // Guest emails and tests aren't tracked here, so an unknown id is fine.
  return Response.json({ ok: true, known: Boolean(data) });
}
