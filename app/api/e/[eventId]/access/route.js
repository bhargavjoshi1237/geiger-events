import { REFUSALS } from "@/lib/events/page_access/refusals";
import { eventGate, inviteByToken, passForVisit, setUnlockCookie } from "@/lib/events/page_access/server";
import { callerKey, underLimit } from "@/lib/net/public_limit";
import { UUID_RE, json } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

const MINUTE = 60;

const answer = async (eventId, gate) => ({
  open: gate.open,
  lock: gate.lock || null,
  requireSignin: gate.requireSignin,
  signedIn: gate.visitor.signedIn,
  pass: await passForVisit(eventId, gate),
});

// Whether this visitor may open the event, from their cookie or their sign-in.
export async function GET(request, { params }) {
  const { eventId } = await params;
  try {
    const gate = await eventGate(request, eventId);
    if (!gate.found || (gate.draft && gate.via !== "staff")) return json({ error: REFUSALS.missing.error }, 404);
    return json(await answer(eventId, gate));
  } catch (error) {
    console.error("[e.access]", error);
    return json({ error: "Couldn't check your access. Try again." }, 500);
  }
}

// Body { password } or { invite }. The password is compared in the database and never sent back.
export async function POST(request, { params }) {
  const { eventId } = await params;
  if (!UUID_RE.test(String(eventId || ""))) return json({ error: REFUSALS.missing.error }, 404);
  const body = await request.json().catch(() => ({}));
  const sb = adminClient();
  if (!sb) return json({ error: "Event access isn't available right now." }, 503);
  try {
    const gate = await eventGate(request, eventId);
    if (!gate.found || (gate.draft && gate.via !== "staff")) return json({ error: REFUSALS.missing.error }, 404);
    if (gate.open) return json(await answer(eventId, gate));

    // Eight tries per address every ten minutes, and a ceiling per event so many addresses can't share the guessing.
    const mine = await underLimit(sb, `event-unlock:${eventId}:${callerKey(request)}`, 8, 10 * MINUTE);
    if (!mine || !(await underLimit(sb, `event-unlock:${eventId}`, 300, 60 * MINUTE))) return json({ error: "Too many tries. Wait ten minutes and try again." }, 429);

    let unlock;
    if (gate.lock === "password") {
      const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
      if (!password) return json({ error: "Enter the password." }, 400);
      const { data: right, error } = await sb.rpc("check_event_password", { p_event: eventId, p_password: password });
      if (error) throw new Error(`check_event_password: ${error.message}`);
      if (!right) return json({ error: "That password isn't right." }, 403);
      unlock = await setUnlockCookie(eventId, { via: "password", fingerprint: gate.fingerprint });
    } else {
      const invite = await inviteByToken(eventId, body.invite);
      if (!invite) return json({ error: "This invitation has been withdrawn, or the link is incomplete." }, 403);
      unlock = await setUnlockCookie(eventId, { via: "invite", inviteId: invite.id, fingerprint: gate.fingerprint });
    }
    return json(await answer(eventId, await eventGate(request, eventId, { visitor: gate.visitor, unlock })));
  } catch (error) {
    console.error("[e.access]", error);
    return json({ error: "Couldn't check that. Try again." }, 500);
  }
}
