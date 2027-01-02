"use client";

import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { normalizePlaces } from "@/lib/seating/places";
import { chairNote } from "@/lib/seating/seat_rules";
import { normalizeBackground, normalizeField } from "./seat_maps";
import { selectAllById } from "./select_all";

// Data-access layer for PER-EVENT seat state — holds and assignments over a
// venue's seat map template (owned by lib/supabase/seat_maps.js). Keeps actions
// pure: validate, console.error on failure, and return null / false / [] —
// never throw, never toast (the screen owns UX).
//
// Reads and buyer writes go through security-definer RPCs so the anon
// storefront never touches the tables directly:
//   public_event_seat_map · hold_seats · release_seats · buy_seats
// Organiser writes (paint, hold, give, move) go through functions that check project access.

const ASSIGNMENTS = "seat_assignments";
const NO_SUCH_FUNCTION = new Set(["PGRST202", "PLAYGROUND_UNAVAILABLE"]);
const TOKEN_KEY = "geiger.seatToken";
const HELD_KEY = "geiger.heldSeats";

export function normalizeAssignment(row) {
  if (!row) return null;
  // `seat` is the embedded chair when the caller asked for it (listAssignments
  // does), so a pass or a check-in row can print "Orchestra · F12" directly.
  const seat = row.seat || null;
  const sectionName = seat?.section?.name || "";
  const rowLabel = seat?.row_label ?? "";
  const seatLabel = seat?.seat_label ?? "";
  const label = seat
    ? [sectionName, rowLabel && seatLabel ? `${rowLabel}${seatLabel}` : ""]
        .filter(Boolean)
        .join(" · ")
    : "";
  return {
    id: row.id,
    sectionName,
    rowLabel,
    seatLabel,
    label,
    // What the chair itself is like; only listOrderAssignments reads it.
    seatNote: chairNote(seat),
    eventId: row.event_id ?? null,
    seatId: row.seat_id ?? null,
    orderId: row.order_id ?? null,
    attendeeName: row.attendee_name ?? "",
    attendeeEmail: row.attendee_email ?? "",
    ticketId: row.ticket_id ?? null,
    price: Number(row.price ?? 0),
    status: row.status ?? "sold",
    // Which of the event's hold types a held seat is under; null is a plain hold.
    holdId: row.hold_id ?? null,
    order: row.order
      ? {
          name: row.order.buyer_name ?? "",
          email: row.order.buyer_email ?? "",
          ticket: row.order.ticket_name ?? "",
          quantity: Number(row.order.quantity) || 1,
          total: Number(row.order.total) || 0,
          status: row.order.status ?? "",
        }
      : null,
    note: row.note ?? "",
    createdAt: row.created_at ?? null,
    releasedAt: row.released_at ?? null,
  };
}

// One opaque token per browser session, identifying which holds are "mine".
// Persisted in sessionStorage so a Stripe redirect returns to the same holds.
export function seatToken() {
  if (typeof window === "undefined") return "";
  try {
    let token = window.sessionStorage.getItem(TOKEN_KEY);
    if (!token) {
      token = crypto.randomUUID();
      window.sessionStorage.setItem(TOKEN_KEY, token);
    }
    return token;
  } catch {
    // Private-mode browsers can refuse sessionStorage; a per-load token still
    // works for a single uninterrupted checkout.
    return crypto.randomUUID();
  }
}

// What this tab last held, so a buyer back from Stripe doesn't find their own seats marked as taken.
function rememberHeld(eventId, seatIds, expiresAt) {
  try {
    window.sessionStorage.setItem(HELD_KEY, JSON.stringify({ eventId, seatIds, expiresAt }));
  } catch {
    // Without sessionStorage the seats just show as taken until the hold ends.
  }
}

export function forgetHeldSeats() {
  try {
    window.sessionStorage.removeItem(HELD_KEY);
  } catch {
    // Nothing was remembered.
  }
}

function ownHeldSeats(eventId) {
  try {
    const held = JSON.parse(window.sessionStorage.getItem(HELD_KEY) || "null");
    const live = held?.eventId === eventId && new Date(held.expiresAt).getTime() > Date.now();
    return live && Array.isArray(held.seatIds) ? held.seatIds : [];
  } catch {
    return [];
  }
}

// The map, its sections and seats, plus the ids that are already taken (sold,
// comped, blocked, or live-held). One call serves both the dashboard and the
// anon storefront. Returns null when the event has no seat map configured.
// `ownHoldsOpen` leaves out the seats this tab is holding, for the buyer who's choosing again.
export async function getEventSeating(eventId, { ownHoldsOpen = false } = {}) {
  if (!eventId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb.rpc("public_event_seat_map", {
      p_event_id: eventId,
    });
    if (error) {
      console.error("[seating.get]", error.message);
      return null;
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.map) return null;
    const config = row.map.config && typeof row.map.config === "object" ? row.map.config : {};
    const taken = new Set(Array.isArray(row.taken) ? row.taken : []);
    if (ownHoldsOpen) for (const id of ownHeldSeats(eventId)) taken.delete(id);
    return {
      map: row.map,
      // The canvas furniture, resolved here so every consumer of the map — the
      // picker, the box office — draws the same bowl without repeating it.
      aspect: config.aspect || "16/10",
      field: normalizeField(config),
      decor: config.decor ?? null,
      places: normalizePlaces(config.places),
      background: normalizeBackground(config),
      sections: Array.isArray(row.sections) ? row.sections : [],
      seats: Array.isArray(row.seats) ? row.seats : [],
      taken,
      // Where price levels are painted, for seatPricing().
      paint: Array.isArray(row.paint) ? row.paint : [],
    };
  } catch (e) {
    console.error("[seating.get]", e);
    return null;
  }
}

// The plan's blocks without its seats: enough to draw the venue, at a fraction of the full map's weight.
export async function getEventSeatPlan(eventId) {
  if (!eventId || !isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient()
      .rpc("public_event_seat_map", { p_event_id: eventId })
      .select("map,sections,paint");
    if (error) {
      console.error("[seating.plan]", error.message);
      return null;
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.map) return null;
    const config = row.map.config && typeof row.map.config === "object" ? row.map.config : {};
    return {
      aspect: config.aspect || "16/10",
      field: normalizeField(config),
      sections: Array.isArray(row.sections) ? row.sections : [],
      paint: Array.isArray(row.paint) ? row.paint : [],
    };
  } catch (e) {
    console.error("[seating.plan]", e);
    return null;
  }
}

// Claim seats for this checkout session. Steals expired holds, refuses live
// ones. `rejected` lists seats someone else took first — the screen flips those
// to sold and tells the buyer.
export async function holdSeats(eventId, seatIds, token, minutes = 10) {
  if (!eventId || !seatIds?.length || !token || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb.rpc("hold_seats", {
      p_event_id: eventId,
      p_seat_ids: seatIds,
      p_token: token,
      p_minutes: minutes,
    });
    if (error) {
      console.error("[seating.hold]", error.message);
      return null;
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return null;
    const held = Array.isArray(row.held) ? row.held : [];
    rememberHeld(eventId, held, row.expires_at);
    return {
      ok: row.ok === true,
      held,
      rejected: Array.isArray(row.rejected) ? row.rejected : [],
      expiresAt: row.expires_at ?? null,
    };
  } catch (e) {
    console.error("[seating.hold]", e);
    return null;
  }
}

// Drop this session's holds (buyer closed the picker or changed their mind).
export async function releaseSeats(eventId, token) {
  if (!eventId || !token || !isSupabaseConfigured()) return false;
  forgetHeldSeats();
  try {
    const sb = createClient();
    const { error } = await sb.rpc("release_seats", {
      p_event_id: eventId,
      p_token: token,
    });
    if (error) {
      console.error("[seating.release]", error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.error("[seating.release]", e);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Organiser only: each function checks project access in the database.
// ---------------------------------------------------------------------------

const WITH_SEAT_AND_ORDER =
  "*, seat:seats(row_label, seat_label, kind, note, section:seat_map_sections(name)), order:event_orders(buyer_name, buyer_email, ticket_name, quantity, total, status)";

// Live assignments where `column` is `value`, with their seat and order; null when they couldn't be read.
async function liveAssignments(scope, column, value) {
  if (!value || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await selectAllById(() =>
      sb.from(ASSIGNMENTS).select(WITH_SEAT_AND_ORDER).eq(column, value).is("released_at", null),
    );
    if (error) {
      console.error(`[seating.${scope}]`, error.message);
      return null;
    }
    return (data || []).map(normalizeAssignment);
  } catch (e) {
    console.error(`[seating.${scope}]`, e);
    return null;
  }
}

// Every live assignment for an event. An arena has thousands, so use listOrderAssignments for a single order.
// Reading the table checks access on every row and times out on an arena, so that's only for a database without event_seat_state yet.
export async function listAssignments(eventId) {
  if (!eventId || !isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient().rpc("event_seat_state", { p_event: eventId });
    if (Array.isArray(data)) return data.map(normalizeAssignment);
    if (error && !NO_SUCH_FUNCTION.has(error.code)) {
      console.error("[seating.listAssignments]", error.message);
      return null;
    }
  } catch (e) {
    console.error("[seating.listAssignments]", e);
    return null;
  }
  return liveAssignments("listAssignments", "event_id", eventId);
}

export const listOrderAssignments = (orderId) => liveAssignments("listOrderAssignments", "order_id", orderId);

async function callRpc(scope, name, args) {
  if (!isSupabaseConfigured()) return { data: null, failed: true };
  try {
    const { data, error } = await createClient().rpc(name, args);
    if (error) console.error(`[seating.${scope}]`, error.message);
    return { data: error ? null : data, failed: Boolean(error) };
  } catch (e) {
    console.error(`[seating.${scope}]`, e);
    return { data: null, failed: true };
  }
}

// Paints a price level over whole sections, rows [{ sectionId, rowLabel }] and single seats, replacing finer paint under them.
// A null level clears instead. True when it saved.
export async function paintSeats(eventId, levelId, { sectionIds = [], rows = [], seatIds = [] } = {}) {
  if (!eventId || !(sectionIds.length || rows.length || seatIds.length)) return false;
  const { failed } = await callRpc("paint", "paint_seats", {
    p_event: eventId,
    p_level: levelId ?? null,
    p_sections: sectionIds,
    p_rows: rows,
    p_seats: seatIds,
  });
  return !failed;
}

// Takes seats out of their price level, leaving the seats around them as they were. Returns how many were in one, or null.
export async function unpaintSeats(eventId, seatIds) {
  if (!eventId || !seatIds?.length) return null;
  const { data, failed } = await callRpc("unpaint", "unpaint_seats", { p_event: eventId, p_seats: seatIds });
  return failed ? null : Number(data) || 0;
}

// Takes seats off sale under a named hold (null for a plain one), or moves held ones to it: { held, skipped }, or null when it failed.
// Skipped seats are sold, given away or in someone's checkout.
export async function holdOffSale(eventId, seatIds, holdId = null) {
  if (!eventId || !seatIds?.length) return null;
  const { data, failed } = await callRpc("holdOffSale", "hold_off_sale", { p_event: eventId, p_seats: seatIds, p_hold: holdId });
  const row = Array.isArray(data) ? data[0] : data;
  return failed || !row ? null : { held: Number(row.held) || 0, skipped: Number(row.skipped) || 0 };
}

// Puts held seats back on sale: how many, or null when it failed. Never touches a sale.
export async function releaseFromHold(eventId, seatIds) {
  if (!eventId || !seatIds?.length) return null;
  const { data, failed } = await callRpc("releaseFromHold", "release_from_hold", { p_event: eventId, p_seats: seatIds });
  return failed ? null : Number(data) || 0;
}

// A free order for these seats: { ok, orderId, reason }, reason being "taken" or "unavailable"; null when it failed.
export async function giveSeats(eventId, seatIds, { name = "", email = "", ticketId = null, note = "" } = {}) {
  if (!eventId || !seatIds?.length) return null;
  const { data, failed } = await callRpc("give", "give_seats", {
    p_event: eventId,
    p_seats: seatIds,
    p_name: name,
    p_email: email,
    p_ticket_id: ticketId != null ? String(ticketId) : null,
    p_note: note,
  });
  const row = Array.isArray(data) ? data[0] : data;
  return failed || !row ? null : { ok: row.ok === true, orderId: row.order_id ?? null, reason: row.reason ?? "" };
}

// Moves one buyer to another seat: "ok", "taken", "unavailable", or null when it failed.
export async function moveSeat(assignmentId, seatId) {
  if (!assignmentId || !seatId) return null;
  const { data, failed } = await callRpc("move", "move_seat", { p_assignment: assignmentId, p_seat: seatId });
  return failed ? null : data || null;
}

// Return an order's seats to the pool on refund or cancellation. Without this,
// refunded seats leak permanently.
export async function releaseOrderSeats(orderId) {
  if (!orderId || !isSupabaseConfigured()) return false;
  try {
    const sb = createClient();
    const { error } = await sb.rpc("release_order_seats", { p_order_id: orderId });
    if (error) {
      console.error("[seating.releaseOrder]", error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.error("[seating.releaseOrder]", e);
    return false;
  }
}
