import { eventGate } from "@/lib/events/page_access/server";
import { callerKey, underLimit } from "@/lib/net/public_limit";
import { json } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TEN_MINUTES = 600;
const HOUR = 3600;
const refuse = (error, status) => json({ ok: false, error }, status);

// POST { email }: someone leaves their address on an event page and agrees to get emails. It goes into the Contact Book.
// The answer never tells whether the address was there already.
export async function POST(request, { params }) {
  const { eventId } = await params;
  const body = await request.json().catch(() => null);
  const email = String(body?.email ?? "").trim();
  if (email.length > 320 || !EMAIL.test(email)) return refuse("Enter a valid email address.", 400);
  try {
    const gate = await eventGate(request, eventId);
    if (!gate.found || !gate.open) return refuse("This event isn't open.", 404);
    // The team trying out their own draft saves nothing.
    if (gate.draft) return json({ ok: true, saved: false });
    const sb = adminClient();
    if (!(await underLimit(sb, `capture:${callerKey(request)}`, 5, TEN_MINUTES))) return refuse("That's a lot of sign-ups. Please try again in 10 minutes.", 429);
    if (!(await underLimit(sb, `capture-event:${eventId}`, 300, HOUR))) return refuse("This page is taking a lot of sign-ups right now. Please try again later.", 429);
    const { data: saved, error } = await sb.rpc("capture_contact", { p_event: eventId, p_email: email });
    if (error) throw new Error(error.message);
    if (!saved) return refuse("That didn't save. Please try again in a moment.", 503);
    return json({ ok: true, saved: true });
  } catch (error) {
    console.error("[e.capture]", error);
    return refuse("That didn't save. Please try again in a moment.", 503);
  }
}
