import { calendarResponse, eventCalendar } from "@/lib/events/calendar_file";
import { fetchEventRow } from "@/lib/events/fetch_event_row";
import { eventGate } from "@/lib/events/page_access/server";
import { publicEventUrl } from "@/lib/events/public_url";
import { icsFilename } from "@/lib/meetings/ics";
import { adminClient } from "@/lib/supabase/admin";

// A locked event's file goes only to someone who may open the page, and is never kept by a shared cache.
async function unlockedRow(request, id) {
  const gate = await eventGate(request, id);
  if (!gate.open) return null;
  const { data, error } = await adminClient().rpc("unlocked_event", { p_event_id: id });
  if (error) throw new Error(`unlocked_event: ${error.message}`);
  return data;
}

// "Add to calendar" for one public event.
export async function GET(request, { params }) {
  const { id } = await params;
  let row = await fetchEventRow(id);
  const locked = Boolean(row?.locked);
  if (locked) row = await unlockedRow(request, id).catch((e) => console.error("[e.calendar]", e));
  if (!row || !row.event_date) return new Response("Not found", { status: 404 });
  const response = calendarResponse(eventCalendar([row], { urlOf: publicEventUrl }), icsFilename(row.name));
  if (locked) response.headers.set("Cache-Control", "private, no-store");
  return response;
}
