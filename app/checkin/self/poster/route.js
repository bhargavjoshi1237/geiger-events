import { POSTER_PURPOSE } from "@/lib/checkin/self_checkin";
import { signedId } from "@/lib/events/page_access/signed_id";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { UUID_RE, json, userClient } from "@/lib/sourcing/server";

// POST { eventId }: the address behind an event's self check-in poster, for signed-in people who can see check-in.
export async function POST(request) {
  const [body, session] = await Promise.all([request.json().catch(() => null), userClient(request)]);
  if (!session) return json({ error: "Sign in to see the poster." }, 401);
  const eventId = String(body?.eventId || "");
  if (!UUID_RE.test(eventId)) return json({ error: "Pick an event." }, 400);
  const { data, error } = await session.sb.rpc("event_allows", { p_event: eventId, p_permission: "events.check_in.view" });
  if (error) {
    console.error("[checkin.poster]", error.message);
    return json({ error: "Couldn't load the poster. Please try again." }, 503);
  }
  if (!data) return json({ error: "You don't have access to check-in for this event." }, 403);
  return json({ url: `${guestBaseUrl(request)}/checkin/self/${eventId}?k=${signedId(POSTER_PURPOSE, eventId)}` });
}
