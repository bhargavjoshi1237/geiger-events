import { strandedMessage, strandedSeats } from "@/lib/seating/singles";
import { adminClient } from "@/lib/supabase/admin";
import { mapSections, rowState } from "@/lib/supabase/held_inventory";

// The shape of a seat map, which its percent coordinates need before distances mean anything; null when it can't be read.
async function mapAspect(seatMapId) {
  try {
    const { data, error } = await adminClient().from("seat_maps").select("config").eq("id", seatMapId).maybeSingle();
    if (!error && data) return data.config?.aspect || "16/10";
    console.error("[seating.map]", error?.message || "seat map not found");
  } catch (e) {
    console.error("[seating.map]", e);
  }
  return null;
}

// On an event that allows no lone seats, a choice can't leave one empty chair by itself. The page says so too, but it can be skipped.
export async function checkLoneSeats(event, chosenIds, token) {
  const { seatMapId } = event.seating;
  const [seats, sections, aspect] = await Promise.all([rowState(event.id, chosenIds, token), mapSections(seatMapId), mapAspect(seatMapId)]);
  if (!seats || !sections || !aspect) return { error: "Couldn't check the seats next to yours. Please try again.", status: 503 };
  const error = strandedMessage(strandedSeats({ seats, sections, chosenIds, isOpen: (seat) => seat.open, aspect }));
  return error ? { error, status: 409 } : null;
}
