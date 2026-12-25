import { calendarResponse, eventCalendar } from "@/lib/events/calendar_file";
import { fetchEventRow } from "@/lib/events/fetch_event_row";
import { publicEventUrl } from "@/lib/events/public_url";
import { icsFilename } from "@/lib/meetings/ics";

// "Add to calendar" for one public event.
export async function GET(_request, { params }) {
  const { id } = await params;
  const row = await fetchEventRow(id);
  if (!row || row.locked || !row.event_date) return new Response("Not found", { status: 404 });
  return calendarResponse(eventCalendar([row], { urlOf: publicEventUrl }), icsFilename(row.name));
}
