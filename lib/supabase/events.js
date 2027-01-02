import { createClient } from "./client";
import { NOT_COPIED } from "@/lib/events/recurrence";
import { applySaleDefaults } from "@/lib/events/sale_defaults";
import { isPlaygroundActive } from "@/lib/playground/mode";
import { DRAFT_CHECK_SQLSTATE, syncCheck } from "@/lib/events/draft_check";
import { planReuse } from "@/lib/events/reuse/plan";

// Data-access layer for the Events area. The only place that talks to the
// `events.events` table. Keeps actions pure: validate, console.error on
// failure, and return null / false / [] — never throw, never toast (the screen
// owns UX). DB is snake_case; the UI is camelCase, mapped at this boundary.

const TABLE = "events";

// What a call answers when the database update that adds its table or function hasn't been applied yet.
export const NOT_SET_UP = ["PGRST202", "PGRST205", "42P01", "42883", "PLAYGROUND_UNAVAILABLE"];

// The dashboard renders before the table exists (and works against bundled
// sample data when Supabase isn't configured). Guard every call so a missing
// env or missing table degrades to "no DB" rather than crashing.
export function isSupabaseConfigured() {
  // The playground's in-memory client stands in for a configured database.
  if (isPlaygroundActive()) return true;
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

// DB row -> camelCase view model the screens render directly.
export function normalizeEvent(row) {
  if (!row) return null;
  const meta =
    row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  const event = {
    id: row.id,
    name: row.name ?? "",
    status: row.status ?? "Draft",
    type: row.type ?? "In-person",
    date: row.event_date ?? "",
    time: row.event_time ?? "",
    venue: row.venue ?? "",
    // The managed venue this event is held at (null = free-text only). The
    // venue/address/city text above is a denormalized snapshot for display.
    venueId: row.venue_id ?? null,
    address: row.address ?? "",
    city: row.city ?? "",
    timezone: row.timezone ?? "Europe/London",
    capacity: row.capacity ?? 0,
    sold: row.sold ?? 0,
    revenue: Number(row.revenue ?? 0),
    visibility: row.visibility ?? "Public",
    organizer: row.organizer ?? "",
    summary: row.summary ?? "",
    coverUrl: row.cover_url ?? "",
    gallery: Array.isArray(row.gallery) ? row.gallery : [],
    // The series this event belongs to (null = standalone). See series.js.
    seriesId: row.series_id ?? null,
    // The project this event belongs to. Access is scoped to project members
    // (org membership) via RLS — see supabase/sqls/zz_project_access.sql.
    projectId: row.project_id ?? null,
    createdBy: row.created_by ?? null,
    // Whether this event appears on the public Event Wall (lib/supabase/event_wall.js).
    isListable: row.is_listable ?? false,
    createdAt: row.created_at ?? null,
    // "private" or "password" when public_event only says the page is closed.
    ...(row.locked ? { locked: row.locked } : {}),
    // Expansion-bag keys surface as first-class fields on the view model.
    ...meta,
  };
  // Only the public event functions send these, so the editor never sees (or saves) the project's settings as the event's own.
  return row.sale_defaults ? applySaleDefaults(event, row.sale_defaults) : event;
}

// camelCase patch -> snake_case columns. Emits a column only when its key is
// present in `input` (never sold/revenue: only buy_ticket() counts sales), so one updateEvent() serves both a full-form save and a
// single-field inline edit (`{ status }`, `{ visibility }`…).
export function toRow(input) {
  const row = {};
  const map = {
    name: "name",
    status: "status",
    type: "type",
    date: "event_date",
    time: "event_time",
    venue: "venue",
    venueId: "venue_id",
    address: "address",
    city: "city",
    timezone: "timezone",
    visibility: "visibility",
    organizer: "organizer",
    summary: "summary",
    coverUrl: "cover_url",
    // Series membership. `null` un-groups the event; the column accepts it.
    seriesId: "series_id",
    // The owning project (required on create; RLS scopes access to members).
    projectId: "project_id",
    createdBy: "created_by",
  };
  for (const [key, col] of Object.entries(map)) {
    if (key in input) row[col] = input[key];
  }
  if ("gallery" in input) {
    row.gallery = Array.isArray(input.gallery) ? input.gallery : [];
  }
  // Dates/times empty-string -> null so the date column stays valid.
  if ("date" in input) row.event_date = input.date || null;
  if ("time" in input) row.event_time = input.time || null;
  if ("capacity" in input) row.capacity = Number(input.capacity) || 0;
  if ("isListable" in input) row.is_listable = Boolean(input.isListable);
  return row;
}

// Events in a project, newest first. Requires a project id — without one there
// is nothing to scope to, so we return null (the screen keeps its empty/sample
// state). RLS additionally guarantees only the caller's projects come back.
export async function listEvents(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(TABLE)
      .select("*")
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) {
      console.error("[events.list]", error.message);
      return null;
    }
    return (data || []).map(normalizeEvent);
  } catch (e) {
    console.error("[events.list]", e);
    return null;
  }
}

// All Events belonging to a series, newest first. Powers the series editor's
// member list. Returns null when the DB is absent so the screen can fall back
// to sample data.
export async function listEventsBySeries(seriesId) {
  if (!seriesId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(TABLE)
      .select("*")
      .eq("series_id", seriesId)
      .is("deleted_at", null)
      .order("event_date", { ascending: true });
    if (error) {
      console.error("[events.listBySeries]", error.message);
      return null;
    }
    return (data || []).map(normalizeEvent);
  } catch (e) {
    console.error("[events.listBySeries]", e);
    return null;
  }
}

// Events a repeating event has created, soonest first.
export async function listOccurrences(sourceId) {
  if (!sourceId || !isSupabaseConfigured()) return [];
  try {
    const { data, error } = await createClient().from(TABLE).select("*").eq("metadata->occurrence->>sourceId", sourceId).is("deleted_at", null).order("event_date", { ascending: true }).limit(500);
    if (error) console.error("[events.occurrences]", error.message);
    return (data || []).map(normalizeEvent);
  } catch (e) {
    console.error("[events.occurrences]", e);
    return [];
  }
}

// The project's own view of its Event Wall — listable, not soft-deleted, soonest first. Members only (RLS).
export async function listListableEvents(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(TABLE)
      .select("*")
      .eq("project_id", projectId)
      .eq("is_listable", true)
      .is("deleted_at", null)
      .order("event_date", { ascending: true });
    if (error) {
      console.error("[events.listListable]", error.message);
      return null;
    }
    return (data || []).map(normalizeEvent);
  } catch (e) {
    console.error("[events.listListable]", e);
    return null;
  }
}

// One of the event functions a signed-out visitor may call, mapped like a row.
async function readPublic(fn, args, label) {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient().rpc(fn, args);
    if (error) {
      console.error(`[events.${label}]`, error.message);
      return null;
    }
    return data;
  } catch (e) {
    console.error(`[events.${label}]`, e);
    return null;
  }
}

// What a visitor may see of an event; `locked` is set when the page is private or behind a password.
export async function getPublicEvent(id) {
  return id ? normalizeEvent(await readPublic("public_event", { p_event_id: id }, "public")) : null;
}

// The published events on a project's public Event Wall, soonest first. Powers app/w/[slug].
export async function listPublicWallEvents(projectId) {
  const rows = projectId ? await readPublic("public_wall_events", { p_project_id: projectId }, "wall") : null;
  return Array.isArray(rows) ? rows.map(normalizeEvent) : null;
}

// The event as door, kiosk and issuing staff see it, for the access code they signed in with.
export async function getStaffEvent(id, code) {
  if (!id || !code) return null;
  return normalizeEvent(await readPublic("staff_event", { p_event_id: id, p_code: code }, "staff"));
}

// The full event for a project member (or a server `client`); a visitor gets the public version.
export async function getEvent(id, { client } = {}) {
  if (!id || !isSupabaseConfigured()) return null;
  try {
    const sb = client || createClient();
    const { data, error } = await sb
      .from(TABLE)
      .select("*")
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) {
      console.error("[events.get]", error.message);
      return null;
    }
    if (!data && !client) return await getPublicEvent(id);
    return normalizeEvent(data);
  } catch (e) {
    console.error("[events.get]", e);
    return null;
  }
}

// Insert. Honors a caller-supplied `id` (the UI mints a UUID up front for
// optimistic rendering) so the row and the optimistic list entry stay in sync.
export async function createEvent(input) {
  if (!isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const payload = toRow(input);
    if (input.id) payload.id = input.id;
    if (input.pageDesign) payload.metadata = { pageDesign: input.pageDesign };
    const { data, error } = await sb
      .from(TABLE)
      .insert(payload)
      .select("*")
      .single();
    if (error) {
      console.error("[events.create]", error.message);
      return null;
    }
    return normalizeEvent(data);
  } catch (e) {
    console.error("[events.create]", e);
    return null;
  }
}

// Settings a reused event must not inherit: what no copy does, and its own draft history.
const NOT_REUSED = [...NOT_COPIED, "draftCheck", "firstPublished"];

// Copies an event into an unlisted draft on a new date, with a checklist of every old date, price and link to confirm.
export async function reuseEvent(event, { id, name, date, createdBy }) {
  if (!event?.id || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data: source, error: readError } = await sb.from(TABLE).select("metadata").eq("id", event.id).single();
    if (readError) {
      console.error("[events.reuse]", readError.message);
      return null;
    }
    const kept = Object.fromEntries(Object.entries(source.metadata || {}).filter(([key]) => !NOT_REUSED.includes(key)));
    // Shared ticket types keep their own sales window, which doesn't move with the event.
    const typeIds = (Array.isArray(kept.tickets) ? kept.tickets : []).map((ticket) => ticket?.ticketTypeId).filter(Boolean);
    const { data: ticketTypes, error: typesError } = typeIds.length
      ? await sb.from("ticketing_records").select("id,name,config").in("id", [...new Set(typeIds)]).is("deleted_at", null)
      : { data: [] };
    if (typesError) {
      console.error("[events.reuse]", typesError.message);
      return null;
    }
    const { summary, metadata: moved, check } = planReuse({ event, metadata: kept, ticketTypes, check: source.metadata?.draftCheck }, { id, name, date });
    const metadata = { ...moved, draftCheck: check };
    // Images stay with the original: they live in its folder.
    const row = toRow({ ...event, name, date, summary, createdBy, status: "Draft", isListable: false, coverUrl: "", gallery: [] });
    const { data, error } = await sb.from(TABLE).insert({ ...row, id, metadata }).select("*").single();
    if (error) {
      console.error("[events.reuse]", error.message);
      return null;
    }
    // Where price levels are painted lives outside the metadata; a copy without it would sell those seats at another price.
    if (metadata.seating?.levels?.length) {
      const { error: paintError } = await sb.rpc("copy_seat_levels", { p_from: event.id, p_to: id });
      if (paintError) {
        console.error("[events.reuse]", paintError.message);
        await sb.from(TABLE).delete().eq("id", id);
        return null;
      }
    }
    return normalizeEvent(data);
  } catch (e) {
    console.error("[events.reuse]", e);
    return null;
  }
}

// Returns the saved event, null when it failed, or false when the event is a draft that still has things to check.
export async function updateEvent(id, patch) {
  if (!id || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(TABLE)
      .update(toRow(patch))
      .eq("id", id)
      .select("*")
      .single();
    if (error) {
      console.error("[events.update]", error.message);
      return error.code === DRAFT_CHECK_SQLSTATE ? false : null;
    }
    return normalizeEvent(data);
  } catch (e) {
    console.error("[events.update]", e);
    return null;
  }
}

// Shallow-merge a config patch into the event's metadata bag (one top-level key
// per editor section). Returns true on success, false on error, or null when
// Supabase isn't configured (local-only mode — the caller treats that as a
// successful local update).
export async function updateEventMeta(eventId, patch) {
  if (!eventId || !patch) return false;
  if (!isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { error } = await sb.rpc("event_merge_meta", {
      p_id: eventId,
      p_patch: patch,
    });
    if (error) {
      console.error("[events.mergeMeta]", error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.error("[events.mergeMeta]", e);
    return false;
  }
}

// Reads the event as it is saved now, lets `change` answer its checklist, and stores what that returns. Gives back the saved event, or null.
export async function updateDraftCheck(id, change) {
  const saved = await getEvent(id);
  if (!saved?.draftCheck) return null;
  // Someone published it meanwhile, which closed its checklist for good.
  if (saved.status !== "Draft") return saved;
  const patch = change({ ...saved, draftCheck: syncCheck(saved.draftCheck, saved) });
  if (patch.draftCheck === saved.draftCheck) return saved;
  return (await updateEventMeta(id, patch)) ? { ...saved, ...patch } : null;
}

// Whether a version or a copy of this event still shows a file from its folder. When that can't be read the answer is yes, so nothing is deleted by mistake.
export async function isFileShared(eventId, path) {
  const sb = createClient();
  const { data: inUse, error: useError } = await sb.rpc("event_file_in_use", { p_event: eventId, p_path: path });
  if (useError && !NOT_SET_UP.includes(useError.code)) console.error("[events.isFileShared]", useError.message);
  if (inUse || (useError && !NOT_SET_UP.includes(useError.code))) return true;
  const { data, error } = await sb
    .from(TABLE)
    .select("metadata")
    .contains("metadata", { draftCheck: { from: { events: [eventId] } } })
    .is("deleted_at", null);
  if (error) console.error("[events.isFileShared]", error.message);
  return Boolean(error) || data.some((row) => JSON.stringify(row.metadata).includes(path));
}

// Fresh copies of these events, for working out a bulk edit from what is saved now. Null when they couldn't be read.
export async function listEventsByIds(ids) {
  if (!ids?.length || !isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient().from(TABLE).select("*").in("id", ids).is("deleted_at", null);
    if (error) {
      console.error("[events.byIds]", error.message);
      return null;
    }
    return (data || []).map(normalizeEvent);
  } catch (e) {
    console.error("[events.byIds]", e);
    return null;
  }
}

// Saves the edits planBulkEdit worked out: [{ id, status, event }], or null when nothing was saved.
export async function bulkEditEvents(edits) {
  if (!edits?.length || !isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient().rpc("bulk_edit_events", { p_edits: edits });
    if (error) {
      console.error("[events.bulkEdit]", error.message);
      return null;
    }
    return (data || []).map((row) => ({ ...row, event: normalizeEvent(row.event) }));
  } catch (e) {
    console.error("[events.bulkEdit]", e);
    return null;
  }
}

// Soft delete — sets deleted_at; lists filter it out.
export async function softDeleteEvent(id) {
  if (!id || !isSupabaseConfigured()) return false;
  try {
    const sb = createClient();
    const { error } = await sb
      .from(TABLE)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    if (error) {
      console.error("[events.delete]", error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.error("[events.delete]", e);
    return false;
  }
}
