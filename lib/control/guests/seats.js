import { seatSummary } from "../../seating/seat_labels.js";
import { selectAll } from "../../supabase/select_all.js";
import { registrationView } from "../records.js";

const emailKey = (email) => String(email || "").trim().toLowerCase();

// Map of email -> { seats, label } for these guests' live seats; empty when the read fails, so the list still loads.
async function seatsByEmail(db, eventId, emails) {
  const wanted = [...new Set(emails.filter(Boolean).flatMap((email) => [email, emailKey(email)]))];
  const out = new Map();
  if (!wanted.length) return out;
  try {
    const { data, error } = await selectAll(() =>
      db
        .from("seat_assignments")
        .select("id, attendee_email, seat:seats(row_label, seat_label, section:seat_map_sections(name))")
        .eq("event_id", eventId)
        .in("attendee_email", wanted)
        .is("released_at", null)
        .order("id"),
    );
    if (error) {
      console.error("[control.guests.seats]", error.message);
      return out;
    }
    for (const { attendee_email: email, seat } of data) {
      if (!seat) continue;
      const key = emailKey(email);
      if (!out.has(key)) out.set(key, { seats: [], label: "" });
      out.get(key).seats.push({ section: seat.section?.name || "", row: seat.row_label || "", seat: seat.seat_label || "" });
    }
    for (const entry of out.values()) entry.label = seatSummary(entry.seats);
  } catch (e) {
    console.error("[control.guests.seats]", e);
  }
  return out;
}

// Guests with their seats, read once for the whole list: checkout files a buyer's registration and their seats under one email.
export async function guestViews(db, eventId, rows, isInside = () => false) {
  const seating = await seatsByEmail(db, eventId, rows.map((r) => r.email));
  return rows.map((r) => registrationView(r, isInside(r), seating.get(emailKey(r.email))));
}
