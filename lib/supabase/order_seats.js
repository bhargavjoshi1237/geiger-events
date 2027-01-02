import { seatSummary } from "@/lib/seating/seat_labels";
import { chairNote } from "@/lib/seating/seat_rules";

import { adminClient } from "./admin";
import { selectAll } from "./select_all";

// Server-only: the live seats behind each order, for tickets, emails and the door.

const CHUNK = 200;

// Map of orderId -> { seats: [{ section, row, seat }], label }, a seat with something to know about it also having a `note`; orders without seats are absent, and null means the read failed.
export async function seatsForOrders(orderIds, { client = null } = {}) {
  const ids = [...new Set((orderIds || []).filter(Boolean))];
  const out = new Map();
  if (!ids.length) return out;
  const db = client || adminClient();
  if (!db) return null;
  try {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const batch = ids.slice(i, i + CHUNK);
      const { data, error } = await selectAll(() =>
        db
          .from("seat_assignments")
          .select("order_id, seat:seats(row_label, seat_label, kind, note, section:seat_map_sections(name))")
          .in("order_id", batch)
          .is("released_at", null)
          .order("id"),
      );
      if (error) {
        console.error("[order_seats]", error.message);
        return null;
      }
      for (const row of data || []) {
        if (!row.seat) continue;
        if (!out.has(row.order_id)) out.set(row.order_id, { seats: [], label: "" });
        const note = chairNote(row.seat);
        out.get(row.order_id).seats.push({
          section: row.seat.section?.name || "",
          row: row.seat.row_label || "",
          seat: row.seat.seat_label || "",
          ...(note ? { note } : {}),
        });
      }
    }
    for (const entry of out.values()) entry.label = seatSummary(entry.seats);
    return out;
  } catch (e) {
    console.error("[order_seats]", e);
    return null;
  }
}
