import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";
import { adminClient } from "@/lib/supabase/admin";

import { UUID } from "./guard.js";
import { loadSenders } from "./context.js";

// The person's own message behind a public link, or null. Links in a test email carry "test" instead of an id.
export async function loadSend(id) {
  if (id === "test") return { test: true };
  const sb = adminClient();
  if (!sb || !UUID.test(String(id || ""))) return null;
  const { data: send, error } = await sb.from("message_sends").select("*").eq("id", id).maybeSingle();
  if (error) console.error("[messaging.public]", error.message);
  if (!send) return null;
  const [senders, eventRes] = await Promise.all([
    loadSenders(sb, [send.project_id]),
    send.event_id ? sb.from("events").select("*").eq("id", send.event_id).eq("project_id", send.project_id).is("deleted_at", null).maybeSingle() : { data: null },
  ]);
  const event = eventRes.data;
  return {
    sb,
    send,
    organizer: senders.get(send.project_id)?.name || "This organizer",
    event: event && { id: event.id, name: event.name || "Event", when: eventWhen(event), where: eventWhere(event), cancelled: event.status === "Cancelled", coverUrl: event.cover_url || "" },
  };
}

// "a•••@example.com": enough for the person to know it's theirs.
export function maskAddress(address, channel = "email") {
  const text = String(address || "");
  if (channel === "sms" || channel === "whatsapp") return text ? `number ending ${text.slice(-3)}` : "";
  const [name, domain] = text.split("@");
  return domain ? `${name.slice(0, 1)}•••@${domain}` : "";
}

// The network address a public limit is counted against. The site sits behind Cloudflare, which names the visitor in its own header;
// the other two can hold the proxy's address, and then every guest would share one limit.
export const callerKey = (request) =>
  String(request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || "unknown").split(",")[0].trim().slice(0, 60);

export async function allowHit(sb, key, limit, seconds) {
  const { data, error } = await sb.rpc("allow_public_hit", { p_key: key, p_limit: limit, p_window_seconds: seconds });
  // If the counter can't be read the visitor isn't punished for it.
  if (error) console.error("[public.limit]", error.message);
  return error ? true : Boolean(data);
}
