"use client";

import { seatFields } from "@/lib/seating/seat_fields";

import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { selectAll } from "./select_all";

// Data-access layer for the Check-in area. The only place that talks to the
// events.checkin_* tables. Pure: validate, console.error on failure, return
// null / false / [] — never throw, never toast (the screen owns UX). DB is
// snake_case; the UI is camelCase, mapped at this boundary.
//
//   checkin_settings   — one row per project: global feature flags + config.
//   checkin_attendance — check-in records (Real-time Attendance / scanner).
//   checkin_staff_roles — staff scanning roles + access code (route auth).
//   checkin_leads      — exhibitor lead captures (CSV export).
//
// Per-EVENT config is NOT here — it lives in events.events.metadata.checkin,
// written through updateEventMeta (event_merge_meta RPC). Feature-slice config
// defaults live UI-side in the area's constants.js; this layer returns raw bags.

// --- checkin_settings (project singleton) ------------------------------------

const SETTINGS_TABLE = "checkin_settings";

export function normalizeSettings(row) {
  if (!row) return null;
  return {
    id: row.id ?? null,
    projectId: row.project_id ?? null,
    config: row.config && typeof row.config === "object" ? row.config : {},
    createdBy: row.created_by ?? null,
  };
}

// The project's settings row. Returns a usable object even when no row exists
// yet ({ config: {} }) so the screen can render and the first save creates it.
// null only signals not-configured / read failure.
export async function getCheckinSettings(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(SETTINGS_TABLE)
      .select("*")
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) {
      console.error("[checkin.getSettings]", error.message);
      return null;
    }
    return data
      ? normalizeSettings(data)
      : { id: null, projectId, config: {} };
  } catch (e) {
    console.error("[checkin.getSettings]", e);
    return null;
  }
}

// Shallow-merge a config patch (a full feature slice, e.g. { doorSales: {…} })
// into the project's settings row, upserting it. Returns the merged config, or
// false on a write failure, or null when not configured.
export async function updateCheckinSettings(projectId, patch) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb.rpc("checkin_settings_merge", {
      p_project: projectId,
      p_patch: patch && typeof patch === "object" ? patch : {},
    });
    if (error) {
      console.error("[checkin.updateSettings]", error.message);
      return false;
    }
    return data && typeof data === "object" ? data : {};
  } catch (e) {
    console.error("[checkin.updateSettings]", e);
    return false;
  }
}

// --- checkin_attendance ------------------------------------------------------

const ATTENDANCE_TABLE = "checkin_attendance";

export function normalizeAttendance(row) {
  if (!row) return null;
  return {
    id: row.id,
    eventId: row.event_id ?? null,
    projectId: row.project_id ?? null,
    registrationId: row.registration_id ?? null,
    orderId: row.order_id ?? null,
    attendeeName: row.attendee_name ?? "",
    ticketCode: row.ticket_code ?? "",
    gate: row.gate ?? "",
    zone: row.zone ?? "",
    sessionId: row.session_id ?? "",
    method: row.method ?? "manual",
    checkedInBy: row.checked_in_by ?? "",
    status: row.status ?? "in",
    checkedInAt: row.checked_in_at ?? null,
  };
}

function attendanceToRow(input) {
  const row = {};
  const map = {
    eventId: "event_id",
    projectId: "project_id",
    registrationId: "registration_id",
    orderId: "order_id",
    attendeeName: "attendee_name",
    ticketCode: "ticket_code",
    gate: "gate",
    zone: "zone",
    sessionId: "session_id",
    method: "method",
    checkedInBy: "checked_in_by",
    status: "status",
  };
  for (const [key, col] of Object.entries(map)) if (key in input) row[col] = input[key];
  return row;
}

export async function listAttendanceByProject(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(ATTENDANCE_TABLE)
      .select("*")
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .order("checked_in_at", { ascending: false });
    if (error) {
      console.error("[checkin.listAttendance]", error.message);
      return null;
    }
    return (data || []).map(normalizeAttendance);
  } catch (e) {
    console.error("[checkin.listAttendance]", e);
    return null;
  }
}

export async function listAttendanceByEvent(eventId) {
  if (!eventId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(ATTENDANCE_TABLE)
      .select("*")
      .eq("event_id", eventId)
      .is("deleted_at", null)
      .order("checked_in_at", { ascending: false });
    if (error) {
      console.error("[checkin.listAttendanceByEvent]", error.message);
      return null;
    }
    return (data || []).map(normalizeAttendance);
  } catch (e) {
    console.error("[checkin.listAttendanceByEvent]", e);
    return null;
  }
}

// Record a check-in. Honors a caller-supplied id so an optimistic row and the
// inserted row share a UUID.
export async function createCheckin(input) {
  if (!isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const payload = attendanceToRow(input);
    if (input.id) payload.id = input.id;
    const { data, error } = await sb
      .from(ATTENDANCE_TABLE)
      .insert(payload)
      .select("*")
      .single();
    if (error) {
      console.error("[checkin.createCheckin]", error.message);
      return null;
    }
    return normalizeAttendance(data);
  } catch (e) {
    console.error("[checkin.createCheckin]", e);
    return null;
  }
}

// The reserved seats at an event by guest email (lower case), for lists of registrations: a paid guest's seats are
// recorded under the email they bought with. Map of email → { seats, seatLabel }, or null on failure.
export async function listSeatsByEmail(eventId) {
  if (!eventId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await selectAll(() =>
      sb
        .from("seat_assignments")
        .select("id, attendee_email, seat:seats(row_label, seat_label, section:seat_map_sections(name))")
        .eq("event_id", eventId)
        .is("released_at", null)
        .neq("attendee_email", "")
        .order("id"),
    );
    if (error) {
      console.error("[checkin.listSeatsByEmail]", error.message);
      return null;
    }
    const byEmail = new Map();
    for (const { attendee_email: email, seat } of data || []) {
      if (!seat) continue;
      const key = email.trim().toLowerCase();
      if (!byEmail.has(key)) byEmail.set(key, []);
      byEmail.get(key).push({ section: seat.section?.name || "", row: seat.row_label || "", seat: seat.seat_label || "" });
    }
    return new Map([...byEmail].map(([email, seats]) => [email, seatFields(seats)]));
  } catch (e) {
    console.error("[checkin.listSeatsByEmail]", e);
    return null;
  }
}

// --- checkin_staff_roles -----------------------------------------------------

const ROLES_TABLE = "checkin_staff_roles";

// staff = /checkin + /door, kiosk = /kiosk, issue = /issue (inventory hand-out).
// Separate code spaces, so one type's code can never open another's route.
const ROLE_TYPES = ["staff", "kiosk", "issue"];
const roleType = (value) => (ROLE_TYPES.includes(value) ? value : "staff");

export function normalizeStaffRole(row) {
  if (!row) return null;
  return {
    id: row.id,
    projectId: row.project_id ?? null,
    name: row.name ?? "Untitled role",
    type: roleType(row.type),
    permissions:
      row.permissions && typeof row.permissions === "object"
        ? row.permissions
        : {},
    accessCode: row.access_code ?? "",
    active: row.active ?? true,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at ?? null,
  };
}

function roleToRow(input) {
  const row = {};
  if ("projectId" in input) row.project_id = input.projectId;
  if ("name" in input) row.name = input.name || "Untitled role";
  if ("type" in input) row.type = roleType(input.type);
  if ("permissions" in input) {
    row.permissions =
      input.permissions && typeof input.permissions === "object"
        ? input.permissions
        : {};
  }
  if ("accessCode" in input) row.access_code = input.accessCode || null;
  if ("active" in input) row.active = Boolean(input.active);
  if ("createdBy" in input) row.created_by = input.createdBy;
  return row;
}

export async function listStaffRoles(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(ROLES_TABLE)
      .select("*")
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) {
      console.error("[checkin.listStaffRoles]", error.message);
      return null;
    }
    return (data || []).map(normalizeStaffRole);
  } catch (e) {
    console.error("[checkin.listStaffRoles]", e);
    return null;
  }
}

export async function createStaffRole(input) {
  if (!isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const payload = roleToRow(input);
    if (input.id) payload.id = input.id;
    const { data, error } = await sb
      .from(ROLES_TABLE)
      .insert(payload)
      .select("*")
      .single();
    if (error) {
      console.error("[checkin.createStaffRole]", error.message);
      return null;
    }
    return normalizeStaffRole(data);
  } catch (e) {
    console.error("[checkin.createStaffRole]", e);
    return null;
  }
}

export async function updateStaffRole(id, patch) {
  if (!id || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(ROLES_TABLE)
      .update(roleToRow(patch))
      .eq("id", id)
      .select("*")
      .single();
    if (error) {
      console.error("[checkin.updateStaffRole]", error.message);
      return null;
    }
    return normalizeStaffRole(data);
  } catch (e) {
    console.error("[checkin.updateStaffRole]", e);
    return null;
  }
}

export async function softDeleteStaffRole(id) {
  if (!id || !isSupabaseConfigured()) return false;
  try {
    const sb = createClient();
    const { error } = await sb
      .from(ROLES_TABLE)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    if (error) {
      console.error("[checkin.deleteStaffRole]", error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.error("[checkin.deleteStaffRole]", e);
    return false;
  }
}

// --- checkin_leads -----------------------------------------------------------

const LEADS_TABLE = "checkin_leads";

export function normalizeLead(row) {
  if (!row) return null;
  return {
    id: row.id,
    eventId: row.event_id ?? null,
    projectId: row.project_id ?? null,
    exhibitor: row.exhibitor ?? "",
    attendeeName: row.attendee_name ?? "",
    contact: row.contact && typeof row.contact === "object" ? row.contact : {},
    capturedAt: row.captured_at ?? null,
  };
}

export async function listLeadsByProject(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(LEADS_TABLE)
      .select("*")
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .order("captured_at", { ascending: false });
    if (error) {
      console.error("[checkin.listLeads]", error.message);
      return null;
    }
    return (data || []).map(normalizeLead);
  } catch (e) {
    console.error("[checkin.listLeads]", e);
    return null;
  }
}

// --- Staff-route RPCs (Phase 2) ----------------------------------------------
// Anonymous, access-code-gated. These call SECURITY DEFINER RPCs
// (supabase/sqls/checkin_routes.sql) so an anon staff device can read/admit
// without the member-only RLS on checkin_attendance. Pure: return data / null.

// Validate a staff access code for an event → the role { id, name, permissions,
// type } or null (invalid / not configured). `type` ("staff" | "kiosk") scopes
// the lookup so the two code spaces stay separate; omit to match either.
export async function validateCheckinCode(eventId, code, type) {
  if (!eventId || !code || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb.rpc("checkin_validate_code", {
      p_event: eventId,
      p_code: code,
      p_type: type || null,
    });
    if (error) {
      console.error("[checkin.validateCode]", error.message);
      return null;
    }
    return data || null;
  } catch (e) {
    console.error("[checkin.validateCode]", e);
    return null;
  }
}

// One checkin_search row. `seats` arrives with migration 20261223120000; before it the guest simply shows no seat.
const searchRow = (r) => ({
  kind: r.kind ?? "registration",
  registrationId: r.registration_id ?? null,
  orderId: r.order_id ?? null,
  name: r.name ?? "",
  email: r.email ?? "",
  ticketCode: r.ticket_code ?? "",
  ticketName: r.ticket_name ?? "",
  partySize: r.party_size ?? 1,
  status: r.status ?? "",
  admissible: r.admissible !== false,
  checkedIn: !!r.checked_in,
  ...seatFields(r.seats),
});

// Search an event's registrations and ticket orders (name / email / ticket code / full id).
// checkedIn is scoped to sessionId (null = the door). Returns rows (camelCase) or null on failure.
export async function searchCheckin(eventId, code, query, sessionId = null) {
  if (!eventId || !code || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb.rpc("checkin_search", {
      p_event: eventId,
      p_code: code,
      p_query: query || "",
      p_session: sessionId || null,
    });
    if (error) {
      console.error("[checkin.search]", error.message);
      return null;
    }
    return (data || []).map(searchRow);
  } catch (e) {
    console.error("[checkin.search]", e);
    return null;
  }
}

// Admit a registration or an order. Returns { ok, already, blocked, capacity, reason, id, name, party, zone, occupancy, cap,
// firstAt, firstGate, firstDevice, replay, override } or null on failure. clientId makes a retry return the original outcome.
export async function admitCheckin(input) {
  const res = await admitCheckinDetailed(input);
  return res.data;
}

function admitArgs({
  eventId,
  code,
  registrationId = null,
  orderId = null,
  name = "",
  ticketCode = null,
  gate = null,
  zone = null,
  sessionId = null,
  method = "manual",
  staff = null,
  clientId = null,
  deviceId = null,
  scannedAt = null,
  overrideReason = null,
}) {
  return {
    p_event: eventId,
    p_code: code,
    p_registration: registrationId,
    p_order: orderId,
    p_name: name,
    p_ticket_code: ticketCode,
    p_gate: gate,
    p_zone: zone,
    p_session: sessionId,
    p_method: method,
    p_staff: staff,
    p_client_id: clientId,
    p_device: deviceId,
    p_scanned_at: scannedAt,
    p_override_reason: overrideReason,
  };
}

// --- Offline-aware staff RPCs ------------------------------------------------
// Each returns { data, error, network }: network = the request never got an answer (offline, timed out), so the
// offline engine queues instead of failing. A refusal from the server is error with network false.

const STAFF_RPC_TIMEOUT_MS = 8000;

async function staffRpc(tag, name, args, timeoutMs = STAFF_RPC_TIMEOUT_MS) {
  if (!isSupabaseConfigured()) return { data: null, error: "not_configured", network: false };
  const controller = typeof AbortController === "undefined" ? null : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const sb = createClient();
    let call = sb.rpc(name, args);
    if (controller) call = call.abortSignal(controller.signal);
    const { data, error, status } = await call;
    if (error) {
      // 502/503/504 (and CDN 52x) = the database never answered; client ids make a later replay safe.
      const network = status === 0 || status >= 502 || /failed to fetch|networkerror|load failed|abort/i.test(error.message || "");
      if (!network) console.error(`[checkin.${tag}]`, error.message);
      return { data: null, error: error.message || "error", network };
    }
    return { data: data ?? null, error: null, network: false };
  } catch (e) {
    return { data: null, error: String(e?.message || e), network: true };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function admitCheckinDetailed(input, timeoutMs) {
  if (!input?.eventId || !input?.code) return Promise.resolve({ data: null, error: "missing", network: false });
  return staffRpc("admit", "checkin_admit", admitArgs(input), timeoutMs);
}

// Scan someone out of a zone (or the venue) → { ok, exited, notInside, name, party, zone, occupancy, cap }.
export function exitCheckinDetailed({
  eventId,
  code,
  registrationId = null,
  orderId = null,
  name = "",
  gate = null,
  zone = null,
  sessionId = null,
  method = "manual",
  staff = null,
  clientId = null,
  deviceId = null,
  scannedAt = null,
}, timeoutMs) {
  if (!eventId || !code) return Promise.resolve({ data: null, error: "missing", network: false });
  return staffRpc("exit", "checkin_exit", {
    p_event: eventId,
    p_code: code,
    p_registration: registrationId,
    p_order: orderId,
    p_name: name,
    p_gate: gate,
    p_zone: zone,
    p_session: sessionId,
    p_method: method,
    p_staff: staff,
    p_client_id: clientId,
    p_device: deviceId,
    p_scanned_at: scannedAt,
  }, timeoutMs);
}

// Search with the network outcome kept, so a dropped connection can fall back to the device's own guest list.
export async function searchCheckinDetailed(eventId, code, query, sessionId = null, zone = null) {
  if (!eventId || !code) return { data: null, error: "missing", network: false };
  const res = await staffRpc("search", "checkin_search", {
    p_event: eventId,
    p_code: code,
    p_query: query || "",
    p_session: sessionId || null,
    p_zone: zone || null,
  });
  if (!res.data) return res;
  return {
    ...res,
    data: res.data.map(searchRow),
  };
}

// The full offline guest list for an event (tickets only when offline mode is on) + gates/zones/caps/policy.
export function fetchCheckinSnapshot({ eventId, code, deviceId, route, appVersion, agent, queued }) {
  if (!eventId || !code) return Promise.resolve({ data: null, error: "missing", network: false });
  return staffRpc("snapshot", "checkin_snapshot", {
    p_event: eventId,
    p_code: code,
    p_device: deviceId || null,
    p_route: route || null,
    p_app_version: appVersion || null,
    p_agent: agent || null,
    p_queued: Number.isFinite(queued) ? queued : null,
  }, 30000);
}

// Replay queued offline scans in order → { serverTime, results: [{ clientId, outcome, ... }] }.
export function syncCheckinQueue({ eventId, code, deviceId, items, route, appVersion, agent, queued }) {
  if (!eventId || !code || !deviceId) return Promise.resolve({ data: null, error: "missing", network: false });
  return staffRpc("sync", "checkin_sync", {
    p_event: eventId,
    p_code: code,
    p_device: deviceId,
    p_items: items || [],
    p_route: route || null,
    p_app_version: appVersion || null,
    p_agent: agent || null,
    p_queued: Number.isFinite(queued) ? queued : null,
  }, 20000);
}

// Liveness ping → { serverTime, occupancy: [{ zoneKey, zone, hardCap, warnPct, occupancy }] }.
export function checkinHeartbeat({ eventId, code, deviceId, route, appVersion, agent, queued }) {
  if (!eventId || !code) return Promise.resolve({ data: null, error: "missing", network: false });
  return staffRpc("heartbeat", "checkin_heartbeat", {
    p_event: eventId,
    p_code: code,
    p_device: deviceId || null,
    p_route: route || null,
    p_app_version: appVersion || null,
    p_agent: agent || null,
    p_queued: Number.isFinite(queued) ? queued : null,
  }, 6000);
}

// Dashboard check-in (signed-in project member) through the capacity-aware admit core → the admit result
// ({ ok, already, blocked, capacity, reason, occupancy, cap, canOverride, override, … }) or null on failure.
export async function admitCheckinAsMember({
  eventId,
  registrationId = null,
  orderId = null,
  name = "",
  method = "manual",
  staff = null,
  overrideReason = null,
  clientId = null,
}) {
  if (!eventId || !isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient().rpc("checkin_admit_member", {
      p_event: eventId,
      p_registration: registrationId,
      p_order: orderId,
      p_name: name,
      p_method: method,
      p_staff: staff,
      p_override_reason: overrideReason,
      p_client_id: clientId,
    });
    if (error) {
      console.error("[checkin.admitAsMember]", error.message);
      return null;
    }
    return data || null;
  } catch (e) {
    console.error("[checkin.admitAsMember]", e);
    return null;
  }
}

// Code validation that tells "wrong code" apart from "no connection" → { role, network }.
export async function validateCheckinCodeDetailed(eventId, code, type) {
  if (!eventId || !code) return { role: null, network: false };
  const res = await staffRpc("validateCode", "checkin_validate_code", {
    p_event: eventId,
    p_code: code,
    p_type: type || null,
  }, 8000);
  // Only a clean "no role" answer means the code is wrong; a server error must not wipe the device's offline unlock.
  return { role: res.data || null, network: res.network || (!res.data && !!res.error) };
}

// Live counts for a route header → { checkedIn, expected } or null.
export async function checkinStats(eventId, code) {
  if (!eventId || !code || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb.rpc("checkin_stats", {
      p_event: eventId,
      p_code: code,
    });
    if (error) {
      console.error("[checkin.stats]", error.message);
      return null;
    }
    return data || null;
  } catch (e) {
    console.error("[checkin.stats]", e);
    return null;
  }
}
