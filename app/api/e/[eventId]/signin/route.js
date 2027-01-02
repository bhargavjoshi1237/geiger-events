import { REFUSALS } from "@/lib/events/page_access/refusals";
import { eventGate } from "@/lib/events/page_access/server";
import { sendSignInCode, signInWithCode } from "@/lib/events/page_access/sign_in";
import { callerKey, underLimit } from "@/lib/net/public_limit";
import { json } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

const TEN_MINUTES = 600;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Signs an attendee in from the event page. Body { email } sends a code; { email, code } checks it.
export async function POST(request, { params }) {
  const { eventId } = await params;
  const body = await request.json().catch(() => ({}));
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
  if (!EMAIL.test(email)) return json({ error: "Enter a valid email address." }, 400);
  const sb = adminClient();
  if (!sb) return json({ error: "Sign-in isn't available right now." }, 503);
  try {
    const gate = await eventGate(request, eventId);
    if (!gate.found || (gate.draft && gate.via !== "staff")) return json({ error: REFUSALS.missing.error }, 404);
    const who = callerKey(request);
    const busy = json({ error: "Too many tries. Wait ten minutes and try again." }, 429);
    if (typeof body.code === "string") {
      if (!(await underLimit(sb, `attendee-code-check:${who}`, 20, TEN_MINUTES))) return busy;
      if (!(await signInWithCode(eventId, email, body.code))) return json({ error: "That code isn't right, or it has expired." }, 403);
      return json({ ok: true, signedIn: true });
    }
    if (!(await underLimit(sb, `attendee-code:${who}`, 8, TEN_MINUTES)) || !(await underLimit(sb, `attendee-code-to:${email}`, 5, 3600))) return busy;
    const sent = await sendSignInCode(eventId, email);
    if (!sent.ok) return json({ error: "We couldn't send the code. Try again in a minute." }, 502);
    return json({ ok: true, sent: true });
  } catch (error) {
    console.error("[e.signin]", error);
    return json({ error: "Couldn't sign you in. Try again." }, 500);
  }
}
