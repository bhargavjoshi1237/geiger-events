import { webinarCalendar } from "@/lib/agenda/calendar";
import { eventById, recordById } from "@/lib/conference/db";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { guestText } from "@/lib/live/rooms";
import { calendarSigned, webinarEnd } from "@/lib/live/webinar_content";
import { UUID } from "@/lib/messaging/guard";
import { allowHit, callerKey } from "@/lib/messaging/public";
import { adminClient } from "@/lib/supabase/admin";

const plain = (message, status) => new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

// ?room=<webinar>&t=<signature>: a webinar as a calendar file, linked from its confirmation email. It never holds the join link.
export async function GET(request, { params }) {
  const { id } = await params;
  const query = new URL(request.url).searchParams;
  const roomId = query.get("room") || "";
  try {
    if (!UUID.test(id) || !UUID.test(roomId) || !calendarSigned(roomId, query.get("t"))) return plain("This calendar link isn't right. Use the link in your email.", 404);
    const sb = adminClient();
    if (!sb) return plain("Couldn't make the calendar file. Try again.", 500);
    if (!(await allowHit(sb, `webinar-ics:${callerKey(request)}`, 60, 600))) return plain("Too many requests. Wait a few minutes and try again.", 429);
    const room = await recordById(sb, roomId, "webinar");
    const event = room?.config?.eventId === id ? await eventById(sb, id) : null;
    if (!event || event.project_id !== room.project_id || !["Scheduled", "Live"].includes(room.status) || !room.starts_at) return plain("This webinar isn't planned any more.", 404);
    const body = webinarCalendar({
      id: room.id, name: room.name || "Webinar", startsAt: room.starts_at, endsAt: webinarEnd(room), eventName: event.name || "", description: guestText(room), url: `${guestBaseUrl(request)}/e/${event.id}/watch`,
    });
    return new Response(body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="webinar.ics"', "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[webinar.calendar]", error);
    return plain("Couldn't make the calendar file. Try again.", 500);
  }
}
