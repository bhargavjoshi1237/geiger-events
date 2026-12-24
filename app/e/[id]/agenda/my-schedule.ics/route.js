import { scheduleCalendar } from "@/lib/agenda/calendar";
import { agendaVisitor, loadAgenda } from "@/lib/agenda/server";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { allowHit, callerKey } from "@/lib/messaging/public";

// The signed-in guest's own schedule as a calendar file.
export async function GET(request, { params }) {
  const { id } = await params;
  try {
    const visitor = await agendaVisitor(request, id);
    if (!visitor.found || !visitor.open || !visitor.emails.length) return new Response("Sign in on the agenda page first.", { status: 403 });
    if (!(await allowHit(visitor.sb, `agenda-ics:${callerKey(request)}`, 60, 600))) return new Response("Too many requests.", { status: 429 });
    const { event } = visitor;
    const body = scheduleCalendar(await loadAgenda(visitor), { eventName: event.name || "Event", venue: event.venue || "", url: `${guestBaseUrl(request)}/e/${event.id}/agenda` });
    return new Response(body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="my-schedule.ics"', "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[agenda.calendar]", error);
    return new Response("Couldn't make the calendar file. Try again.", { status: 500 });
  }
}
