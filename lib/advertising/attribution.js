import { adminClient } from "@/lib/supabase/admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|slack|discord|embedly|headless|lighthouse|curl|wget|python|monitor/i;

// The click behind this request, from the ?via= of the page it was sent from. No cookie is used, so only the same visit counts.
export function visitOf(request) {
  try {
    const via = new URL(request.headers.get("referer") || "").searchParams.get("via") || "";
    return UUID.test(via) ? via.toLowerCase() : "";
  } catch {
    return "";
  }
}

// A real person's click: not a link preview, a crawler or the browser loading ahead.
export function isPerson(request) {
  const agent = request.headers.get("user-agent") || "";
  const ahead = `${request.headers.get("sec-purpose") || ""}${request.headers.get("purpose") || ""}${request.headers.get("x-moz") || ""}`;
  return Boolean(agent) && !BOT.test(agent) && !/prefetch|prerender/i.test(ahead);
}

// Call this when someone starts to order or register: it ties what they do next to the tracked link they came from. Never throws.
export async function noteVisitor(request, { eventId, email }) {
  const visit = visitOf(request);
  if (!visit || !UUID.test(String(eventId || "")) || !String(email || "").includes("@")) return;
  try {
    const { error } = await adminClient().rpc("note_link_intent", { p_visit: visit, p_event: eventId, p_email: String(email).slice(0, 254) });
    if (error) console.error("[links.note]", error.message);
  } catch (e) {
    console.error("[links.note]", e);
  }
}
