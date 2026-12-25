import { visitorKey } from "@/lib/conference/affiliate_server";
import { rows } from "@/lib/conference/db";
import { UUID } from "@/lib/messaging/guard";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { json } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

// POST { ref, url, referrer }: someone opened an affiliate's link. Counts the visit and says how long to remember it.
export async function POST(request, { params }) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const ref = typeof body?.ref === "string" ? body.ref.trim().slice(0, 100) : "";
    const sb = adminClient();
    if (!sb || !UUID.test(id) || !ref) return json({ ok: false });
    if (!(await allowHit(sb, `affiliate-visit:${callerKey(request)}`, 60, 600))) return json({ ok: false }, 429);
    const text = (v) => (typeof v === "string" ? v.slice(0, 2048) : "");
    const result = await rows(sb.rpc("record_affiliate_click", { p_event: id, p_ref: ref, p_visitor: visitorKey(request), p_landing: text(body.url), p_referrer: text(body.referrer) }), "affiliate visit");
    return json({ ok: result.ok === true, days: result.window_days || 0 });
  } catch (error) {
    console.error("[affiliates.visit]", error);
    return json({ ok: false }, 500);
  }
}
