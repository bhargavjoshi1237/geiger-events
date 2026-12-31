import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { selectAll } from "./select_all";

// What members may read about people on a waiting list who picked a ticket. Changes go through the server.
const COLUMNS = "registration_id,ticket_id,ticket_name,quantity,state,amount,currency,hold_until,offer_until,note";

// The project's entries by registration, or null when they can't be read.
export async function listWaitlistEntries(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const { data, error } = await selectAll(() => createClient().from("waitlist_entries").select(COLUMNS).eq("project_id", projectId).order("id"));
    if (error) {
      console.error("[waitlist.list]", error.message);
      return null;
    }
    return new Map(data.map((row) => [row.registration_id, row]));
  } catch (e) {
    console.error("[waitlist.list]", e);
    return null;
  }
}
