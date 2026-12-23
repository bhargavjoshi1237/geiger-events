import { adminClient } from "./admin";
import { selectAll } from "./select_all";

// Server-only: a buyer's live seat and booth holds, read with the service role so checkout can price exactly what buy_seats / buy_booths will book.
// Also what its standing zones have sold. Each returns the rows (possibly empty), or null when they couldn't be read.

const live = () => new Date().toISOString();

export async function heldSeats(eventId, token) {
  const admin = adminClient();
  if (!admin || !eventId || !token) return null;
  try {
    const { data, error } = await admin
      .from("seat_holds")
      .select("seat_id, seats(section_id, seat_map_id, kind, active, section:seat_map_sections(kind))")
      .eq("event_id", eventId)
      .eq("session_token", token)
      .gt("expires_at", live());
    if (error) {
      console.error("[holds.seats]", error.message);
      return null;
    }
    return (data || []).map((row) => ({
      seatId: row.seat_id,
      sectionId: row.seats?.section_id ?? null,
      seatMapId: row.seats?.seat_map_id ?? null,
      kind: row.seats?.kind ?? "standard",
      active: row.seats?.active !== false,
      standing: row.seats?.section?.kind === "ga",
    }));
  } catch (e) {
    console.error("[holds.seats]", e);
    return null;
  }
}

export async function heldBooths(eventId, token) {
  const admin = adminClient();
  if (!admin || !eventId || !token) return null;
  try {
    const { data, error } = await admin
      .from("booth_holds")
      .select("booth_id, hall_booths(price)")
      .eq("event_id", eventId)
      .eq("session_token", token)
      .gt("expires_at", live());
    if (error) {
      console.error("[holds.booths]", error.message);
      return null;
    }
    return (data || []).map((row) => ({ boothId: row.booth_id, price: Number(row.hall_booths?.price) || 0 }));
  } catch (e) {
    console.error("[holds.booths]", e);
    return null;
  }
}

// Every section of a seat map: enough to tell chairs from standing zones and add up their capacity.
export async function mapSections(seatMapId) {
  const admin = adminClient();
  if (!admin || !seatMapId) return null;
  try {
    const { data, error } = await selectAll(() =>
      admin.from("seat_map_sections").select("id, kind, capacity").eq("seat_map_id", seatMapId).order("id"),
    );
    if (error) {
      console.error("[holds.sections]", error.message);
      return null;
    }
    return data;
  } catch (e) {
    console.error("[holds.sections]", e);
    return null;
  }
}

// The chairs ever sold under a ticket, released ones too, each with the size of its order.
export async function soldSeatRows(eventId, ticketId) {
  const admin = adminClient();
  if (!admin || !eventId || ticketId == null) return null;
  try {
    const { data, error } = await selectAll(() =>
      admin
        .from("seat_assignments")
        .select("id, order_id, event_orders(quantity, group_info:metadata->group)")
        .eq("event_id", eventId)
        .eq("ticket_id", String(ticketId))
        .eq("status", "sold")
        .not("order_id", "is", null)
        .order("id"),
    );
    if (error) {
      console.error("[holds.sold]", error.message);
      return null;
    }
    return data.map((row) => ({
      orderId: row.order_id,
      quantity: row.event_orders?.quantity,
      groupSize: row.event_orders?.group_info?.size,
    }));
  } catch (e) {
    console.error("[holds.sold]", e);
    return null;
  }
}
