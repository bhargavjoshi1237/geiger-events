import { REFUSALS } from "@/lib/events/page_access/refusals";
import { isLineToken, leaveLine, newLineToken, visitLine } from "@/lib/events/waiting_room_server";
import { callerKey, underLimit } from "@/lib/net/public_limit";
import { json, UUID_RE } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";

// A buyer's place in the event's waiting room. Body { token } asks where they stand, { join } also puts them in line when they have no place,
// and { token, leave } gives the place up. The answer carries a new token when they joined.
export async function POST(request, { params }) {
  const { eventId } = await params;
  if (!UUID_RE.test(String(eventId || ""))) return json({ error: REFUSALS.missing.error }, 404);
  const body = (await request.json().catch(() => null)) || {};
  const token = isLineToken(body.token) ? body.token : "";
  try {
    if (body.leave === true) {
      if (token) await leaveLine(eventId, token);
      return json({ state: "new" });
    }
    if (token || body.join !== true) {
      const answer = await visitLine(eventId, token);
      if (!answer) return json({ error: REFUSALS.missing.error }, 404);
      if (body.join !== true || !["new", "over"].includes(answer.state)) return json(answer);
    }
    // Generous, because a whole school or office can share one address.
    if (!(await underLimit(adminClient(), `waiting-room:${eventId}:${callerKey(request)}`, 200, 600))) return json({ error: "Too many people are joining from your network. Try again in a few minutes." }, 429);
    const fresh = newLineToken();
    const answer = await visitLine(eventId, fresh, true);
    if (!answer) return json({ error: REFUSALS.missing.error }, 404);
    return json(["off", "early"].includes(answer.state) ? answer : { ...answer, token: fresh });
  } catch (e) {
    console.error("[e.line]", e);
    return json({ error: "Couldn't check your place in line. Try again." }, 503);
  }
}
