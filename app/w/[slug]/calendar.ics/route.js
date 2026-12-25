import { calendarResponse, eventCalendar } from "@/lib/events/calendar_file";
import { publicEventUrl } from "@/lib/events/public_url";
import { anonClient } from "@/lib/sourcing/server";

// A calendar feed of the events on a public Event Wall, for calendar apps to subscribe to.
export async function GET(_request, { params }) {
  const { slug } = await params;
  const sb = anonClient();
  if (!sb) return new Response("Unavailable", { status: 503 });
  const { data: wall, error } = await sb.from("event_wall").select("name,project_id").eq("slug", slug).maybeSingle();
  if (error) {
    console.error("[wall.calendar]", error.message);
    return new Response("Unavailable", { status: 503 });
  }
  if (!wall) return new Response("Not found", { status: 404 });
  const { data: rows, error: readError } = await sb.rpc("public_wall_events", { p_project_id: wall.project_id });
  if (readError) {
    console.error("[wall.calendar]", readError.message);
    return new Response("Unavailable", { status: 503 });
  }
  return calendarResponse(eventCalendar(Array.isArray(rows) ? rows : [], { name: wall.name, urlOf: publicEventUrl }), "events.ics");
}
