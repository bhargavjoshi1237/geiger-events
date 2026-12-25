import { isPerson, visitOf } from "@/lib/advertising/attribution";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { UUID_RE, json } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";
import { limitKey } from "@/lib/visits/limit_key";
import { deviceOf, sourceOf } from "@/lib/visits/source";

const nothing = () => json({ visit: null });

// Counts a visit to a public event page, or how far it got. It answers the same whether or not anything was counted.
// Body: { event, query, referrer, host } for a visit, { event, visit, step: "checkout" | "payment", email? } for a step.
export async function POST(request) {
  try {
    const text = await request.text();
    if (text.length > 6000 || !isPerson(request)) return nothing();
    const body = JSON.parse(text);
    if (!UUID_RE.test(String(body?.event || ""))) return nothing();
    const sb = adminClient();
    const ip = callerKey(request);
    if (!sb || !(await allowHit(sb, limitKey("visits", ip), 120, 600))) return nothing();

    if (body.step) {
      if (!UUID_RE.test(String(body.visit || "")) || !["checkout", "payment"].includes(body.step)) return nothing();
      const { error } = await sb.rpc("note_visit_step", { p_visit: body.visit, p_event: body.event, p_step: body.step, p_email: String(body.email || "").slice(0, 254) });
      if (error) console.error("[visits.step]", error.message);
      return nothing();
    }

    const agent = (request.headers.get("user-agent") || "").slice(0, 400);
    const from = sourceOf({ query: body.query, referrer: body.referrer, ownHost: String(body.host || "") });
    const { data, error } = await sb.rpc("note_page_visit", {
      p_event: body.event,
      p_ip: ip,
      p_agent: agent,
      p_channel: from.channel,
      p_source: from.source,
      p_campaign: from.campaign,
      p_device: deviceOf(agent),
      p_country: String(request.headers.get("x-vercel-ip-country") || "").toUpperCase(),
      p_via: visitOf(request) || null,
    });
    if (error) console.error("[visits.note]", error.message);
    return json({ visit: data || null });
  } catch {
    return nothing();
  }
}
