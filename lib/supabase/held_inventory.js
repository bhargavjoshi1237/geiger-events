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
      .select("seat_id, seats(section_id, seat_map_id, row_label, kind, active, section:seat_map_sections(kind))")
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
      rowLabel: row.seats?.row_label ?? "",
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

// The price level paint touching these sections: [{ sectionId, rowLabel, seatId, levelId }].
export async function sectionPaint(eventId, sectionIds) {
  const admin = adminClient();
  const ids = [...new Set((sectionIds || []).filter(Boolean))];
  if (!admin || !eventId) return null;
  if (!ids.length) return [];
  try {
    const { data, error } = await selectAll(() =>
      admin.from("event_seat_levels").select("id, section_id, row_label, seat_id, level_id").eq("event_id", eventId).in("section_id", ids).order("id"),
    );
    if (error) {
      console.error("[holds.paint]", error.message);
      return null;
    }
    return data.map((row) => ({ sectionId: row.section_id, rowLabel: row.row_label, seatId: row.seat_id, levelId: row.level_id }));
  } catch (e) {
    console.error("[holds.paint]", e);
    return null;
  }
}

// Every chair in the rows of these seats, `open` when someone other than this token could still buy it.
export async function rowState(eventId, seatIds, token) {
  const admin = adminClient();
  if (!admin || !eventId || !seatIds?.length) return null;
  try {
    const { data, error } = await selectAll(() =>
      admin.rpc("event_row_state", { p_event: eventId, p_seats: seatIds, p_token: token || "" }).order("id"),
    );
    if (error) {
      console.error("[holds.rows]", error.message);
      return null;
    }
    return data.map((row) => ({
      id: row.id,
      sectionId: row.section_id,
      rowLabel: row.row_label,
      seatLabel: row.seat_label,
      x: Number(row.x) || 0,
      y: Number(row.y) || 0,
      kind: row.kind,
      open: row.open === true,
    }));
  } catch (e) {
    console.error("[holds.rows]", e);
    return null;
  }
}

// Every section of a seat map: enough to tell chairs from standing zones, add up their capacity and read their rows across.
export async function mapSections(seatMapId) {
  const admin = adminClient();
  if (!admin || !seatMapId) return null;
  try {
    const { data, error } = await selectAll(() =>
      admin.from("seat_map_sections").select("id, kind, capacity, x, y, width, height, rotation").eq("seat_map_id", seatMapId).order("id"),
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

// The chairs sold under a ticket, released ones too, each with the size of its order. Orders whose stock went back on sale are out.
export async function soldSeatRows(eventId, ticketId) {
  const admin = adminClient();
  if (!admin || !eventId || ticketId == null) return null;
  try {
    const { data, error } = await selectAll(() =>
      admin
        .from("seat_assignments")
        .select("id, order_id, event_orders!inner(quantity, group_info:metadata->group, lines:metadata->lines)")
        .eq("event_id", eventId)
        .eq("ticket_id", String(ticketId))
        .eq("status", "sold")
        .is("event_orders.stock_returned_at", null)
        .order("id"),
    );
    if (error) {
      console.error("[holds.sold]", error.message);
      return null;
    }
    return data.map((row) => ({
      orderId: row.order_id,
      // On an order that mixes ticket types, only this ticket's own line counts.
      quantity: row.event_orders?.lines?.find((line) => String(line.ticketId) === String(ticketId))?.qty ?? row.event_orders?.quantity,
      groupSize: row.event_orders?.group_info?.size,
    }));
  } catch (e) {
    console.error("[holds.sold]", e);
    return null;
  }
}
