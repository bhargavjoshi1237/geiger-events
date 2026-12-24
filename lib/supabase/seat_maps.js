"use client";

import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { selectAll } from "./select_all";
import { copyMap } from "@/lib/seating/duplicate";
import { generateSeats } from "@/lib/seating/generate";
import { round2 } from "@/lib/seating/geometry";
import { planSectionSeats } from "@/lib/seating/reconcile";

// Data-access layer for seat map TEMPLATES. The only place that talks to
// events.seat_maps, events.seat_map_sections and events.seats. Keeps actions
// pure: validate, console.error on failure, and return null / false / [] —
// never throw, never toast (the screen owns UX). DB is snake_case; the UI is
// camelCase, mapped at this boundary.
//
// A seat map is one named configuration of a venue (end-stage concert,
// in-the-round, banquet rounds). It is built once and reused by many events;
// per-event seat state lives in lib/supabase/seating.js, not here.
//
// Seat coordinates are always COMPUTED by lib/seating/generate.js — nothing
// upstream supplies them. Every generator call takes the map's `aspect`,
// because the canvas is not square: without it a rotated section's chairs are
// laid out in a sheared space and drift away from the block that owns them.

const MAPS = "seat_maps";
const SECTIONS = "seat_map_sections";
const SEATS = "seats";
const ASSIGNMENTS = "seat_assignments";

// Most chairs one save carries when a whole map is laid out again.
const SAVE_CHUNK = 2000;

// The database refused to delete a chair that is sold, comped or blocked (events.guard_assigned_seat_delete).
const isSeatInUse = (error) => String(error?.message || "").includes("SEAT_IN_USE");

// A map with no config at all keeps the original proscenium look: a stage strip
// across the top with the sections in front of it.
const LEGACY_STAGE = {
  shape: "stage",
  x: 35,
  y: 2,
  width: 30,
  height: 6,
  rotation: 0,
  label: "Stage",
};

// config.stage was the original stage marker; config.field is the bowl-era
// replacement that can also be a pitch, court, rink or ring anywhere on the
// canvas. Reading the old key forward means no migration and no broken maps.
export function normalizeField(config) {
  const field = config?.field;
  if (field && typeof field === "object") return { ...LEGACY_STAGE, ...field };

  const stage = config?.stage;
  if (stage && typeof stage === "object") {
    return {
      ...LEGACY_STAGE,
      label: stage.label || "Stage",
      x: Number(stage.x ?? LEGACY_STAGE.x),
      y: Number(stage.y ?? LEGACY_STAGE.y),
      width: Number(stage.width ?? LEGACY_STAGE.width),
      height: Number(stage.height ?? LEGACY_STAGE.height),
    };
  }
  return { ...LEGACY_STAGE };
}

// The traced-over floor plan image, if one was uploaded. `path` is kept so the
// image can be removed from storage when it's replaced.
export function normalizeBackground(config) {
  const bg = config?.background;
  return {
    url: bg?.url || "",
    path: bg?.path || "",
    opacity: typeof bg?.opacity === "number" ? bg.opacity : 0.6,
  };
}

// DB row -> camelCase view model the screens render directly.
export function normalizeSeatMap(row) {
  if (!row) return null;
  const meta = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  const config = row.config && typeof row.config === "object" ? row.config : {};
  return {
    id: row.id,
    projectId: row.project_id ?? null,
    venueId: row.venue_id ?? null,
    name: row.name ?? "",
    status: row.status ?? "Draft",
    config,
    aspect: config.aspect || "16/10",
    field: normalizeField(config),
    background: normalizeBackground(config),
    createdBy: row.created_by ?? null,
    createdAt: row.created_at ?? null,
    ...meta,
  };
}

export function normalizeSection(row) {
  if (!row) return null;
  return {
    id: row.id,
    seatMapId: row.seat_map_id ?? null,
    name: row.name ?? "",
    kind: row.kind ?? "seated",
    x: Number(row.x ?? 0),
    y: Number(row.y ?? 0),
    width: Number(row.width ?? 0),
    height: Number(row.height ?? 0),
    rotation: Number(row.rotation ?? 0),
    layout: row.layout && typeof row.layout === "object" ? row.layout : {},
    capacity: Number(row.capacity ?? 0),
    sortOrder: Number(row.sort_order ?? 0),
    // A photo of what you see from here; the path is kept so a replaced one can be deleted.
    viewUrl: row.view_url ?? "",
    viewPath: row.view_path ?? "",
  };
}

export function normalizeSeat(row) {
  if (!row) return null;
  return {
    id: row.id,
    seatMapId: row.seat_map_id ?? null,
    sectionId: row.section_id ?? null,
    rowLabel: row.row_label ?? "",
    seatLabel: row.seat_label ?? "",
    x: Number(row.x ?? 0),
    y: Number(row.y ?? 0),
    kind: row.kind ?? "standard",
    note: row.note ?? "",
    companionOf: row.companion_of ?? null,
    active: row.active !== false,
  };
}

// camelCase patch -> snake_case columns. Emits a column only when its key is
// present in `input`, so one update* serves a full save and an inline edit.
function toMapRow(input) {
  const row = {};
  const map = {
    projectId: "project_id",
    venueId: "venue_id",
    name: "name",
    status: "status",
    config: "config",
    createdBy: "created_by",
    metadata: "metadata",
  };
  for (const [key, col] of Object.entries(map)) if (key in input) row[col] = input[key];
  return row;
}

function toSectionRow(input) {
  const row = {};
  const map = {
    seatMapId: "seat_map_id",
    name: "name",
    kind: "kind",
    rotation: "rotation",
    layout: "layout",
    sortOrder: "sort_order",
    viewUrl: "view_url",
    viewPath: "view_path",
  };
  for (const [key, col] of Object.entries(map)) if (key in input) row[col] = input[key];
  for (const key of ["x", "y", "width", "height"]) {
    if (key in input) row[key] = Number(input[key]) || 0;
  }
  if ("capacity" in input) row.capacity = Math.max(0, Number(input.capacity) || 0);
  return row;
}

function toSeatRow(input) {
  const row = {};
  const map = {
    seatMapId: "seat_map_id",
    sectionId: "section_id",
    rowLabel: "row_label",
    seatLabel: "seat_label",
    kind: "kind",
    note: "note",
    companionOf: "companion_of",
    active: "active",
  };
  for (const [key, col] of Object.entries(map)) if (key in input) row[col] = input[key];
  for (const key of ["x", "y"]) if (key in input) row[key] = Number(input[key]) || 0;
  return row;
}

// ---------------------------------------------------------------------------
// Seat maps
// ---------------------------------------------------------------------------

// Configurations for a venue, newest first.
export async function listSeatMaps(venueId) {
  if (!venueId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(MAPS)
      .select("*")
      .eq("venue_id", venueId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) {
      console.error("[seat_maps.list]", error.message);
      return null;
    }
    return (data || []).map(normalizeSeatMap);
  } catch (e) {
    console.error("[seat_maps.list]", e);
    return null;
  }
}

// A configuration with its sections and seats — everything the editor needs.
export async function getSeatMap(id) {
  if (!id || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(MAPS)
      .select("*")
      .eq("id", id)
      .is("deleted_at", null)
      .single();
    if (error) {
      console.error("[seat_maps.get]", error.message);
      return null;
    }
    const [sections, seats] = await Promise.all([listSections(id), listSeats(id)]);
    // Half a map would look like an empty one, and could be copied or edited as if it were.
    if (!sections || !seats) return null;
    return { ...normalizeSeatMap(data), sections, seats };
  } catch (e) {
    console.error("[seat_maps.get]", e);
    return null;
  }
}

export async function createSeatMap(input) {
  if (!isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const payload = toMapRow(input);
    if (input.id) payload.id = input.id; // honour the optimistic UUID
    const { data, error } = await sb.from(MAPS).insert(payload).select("*").single();
    if (error) {
      console.error("[seat_maps.create]", error.message);
      return null;
    }
    return normalizeSeatMap(data);
  } catch (e) {
    console.error("[seat_maps.create]", e);
    return null;
  }
}

export async function updateSeatMap(id, patch) {
  if (!id || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(MAPS)
      .update(toMapRow(patch))
      .eq("id", id)
      .select("*")
      .single();
    if (error) {
      console.error("[seat_maps.update]", error.message);
      return null;
    }
    return normalizeSeatMap(data);
  } catch (e) {
    console.error("[seat_maps.update]", e);
    return null;
  }
}

export async function softDeleteSeatMap(id) {
  if (!id || !isSupabaseConfigured()) return false;
  try {
    const sb = createClient();
    const { error } = await sb
      .from(MAPS)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    if (error) {
      console.error("[seat_maps.delete]", error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.error("[seat_maps.delete]", e);
    return false;
  }
}

// Events that sell from this map, soonest first, or null when they couldn't be read: they lose their seats if it's deleted.
export async function eventsUsingSeatMap(id) {
  if (!id || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from("events")
      .select("id, name")
      .eq("metadata->seating->>seatMapId", id)
      .is("deleted_at", null)
      .order("event_date", { ascending: true });
    if (error) {
      console.error("[seat_maps.eventsUsing]", error.message);
      return null;
    }
    return data || [];
  } catch (e) {
    console.error("[seat_maps.eventsUsing]", e);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

export async function listSections(seatMapId) {
  if (!seatMapId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(SECTIONS)
      .select("*")
      .eq("seat_map_id", seatMapId)
      .order("sort_order", { ascending: true });
    if (error) {
      console.error("[seat_maps.listSections]", error.message);
      return null;
    }
    return (data || []).map(normalizeSection);
  } catch (e) {
    console.error("[seat_maps.listSections]", e);
    return null;
  }
}

export async function createSection(input) {
  if (!isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const payload = toSectionRow(input);
    if (input.id) payload.id = input.id;
    const { data, error } = await sb.from(SECTIONS).insert(payload).select("*").single();
    if (error) {
      console.error("[seat_maps.createSection]", error.message);
      return null;
    }
    return normalizeSection(data);
  } catch (e) {
    console.error("[seat_maps.createSection]", e);
    return null;
  }
}

export async function updateSection(id, patch) {
  if (!id || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(SECTIONS)
      .update(toSectionRow(patch))
      .eq("id", id)
      .select("*")
      .single();
    if (error) {
      console.error("[seat_maps.updateSection]", error.message);
      return null;
    }
    return normalizeSection(data);
  } catch (e) {
    console.error("[seat_maps.updateSection]", e);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Seats
// ---------------------------------------------------------------------------

export async function listSeats(seatMapId) {
  if (!seatMapId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await selectAll(() =>
      sb.from(SEATS).select("*").eq("seat_map_id", seatMapId).order("id"),
    );
    if (error) {
      console.error("[seat_maps.listSeats]", error.message);
      return null;
    }
    return (data || []).map(normalizeSeat);
  } catch (e) {
    console.error("[seat_maps.listSeats]", e);
    return null;
  }
}

// The same change to one or many chairs: their type, note or whether they're there at all. True when every one was saved.
export async function updateSeats(ids, patch) {
  if (!ids?.length || !isSupabaseConfigured()) return false;
  try {
    const sb = createClient();
    // The ids travel in the address, which has a length limit.
    for (let i = 0; i < ids.length; i += 150) {
      const batch = ids.slice(i, i + 150);
      const { data, error } = await sb.from(SEATS).update(toSeatRow(patch)).in("id", batch).select("id");
      if (error || data.length !== batch.length) {
        console.error("[seat_maps.updateSeats]", error?.message || "Some seats are no longer on the map");
        return false;
      }
    }
    return true;
  } catch (e) {
    console.error("[seat_maps.updateSeats]", e);
    return false;
  }
}

// How many live assignments (sold, comped or blocked) hang off a section or a whole map; deleting their chairs would delete them too.
// Returns null when the read failed, which callers treat as "don't touch it".
export async function countLiveAssignments({ sectionId = null, seatMapId = null } = {}) {
  if (!sectionId && !seatMapId) return 0;
  if (!isSupabaseConfigured()) return 0;
  try {
    const sb = createClient();
    let query = sb
      .from(ASSIGNMENTS)
      .select("id, seat:seats!inner(section_id, seat_map_id)", { count: "exact", head: true })
      .is("released_at", null);
    query = sectionId
      ? query.eq("seat.section_id", sectionId)
      : query.eq("seat.seat_map_id", seatMapId);
    const { count, error } = await query;
    if (error) {
      console.error("[seat_maps.countLiveAssignments]", error.message);
      return null;
    }
    return count ?? 0;
  } catch (e) {
    console.error("[seat_maps.countLiveAssignments]", e);
    return null;
  }
}

// What saving `patch` on a section leaves: the section and every one of its chairs, new ones with their ids already set.
function planSave(before, patch, seats, aspect) {
  const after = { ...before, ...patch, layout: { ...before.layout, ...patch.layout } };
  // Rounded like the columns, so the chairs are laid on exactly the block that gets saved.
  for (const key of ["x", "y", "width", "height", "rotation"]) after[key] = round2(Number(after[key]) || 0);
  const plan = planSectionSeats(seats, before, after, aspect);
  const added = plan.add.map((seat) => ({
    note: "",
    companionOf: null,
    active: true,
    ...seat,
    id: crypto.randomUUID(),
    seatMapId: before.seatMapId,
    sectionId: before.id,
  }));
  return { section: { ...after, layout: plan.layout }, seats: [...plan.update, ...added] };
}

const toPutSection = (s) => ({ id: s.id, ...toSectionRow({ capacity: 0, sortOrder: 0, ...s }), seat_map_id: undefined });
const toPutSeat = (s) => ({ id: s.id, ...toSeatRow(s), seat_map_id: undefined });

// Makes sections and all their chairs exactly as given, in one transaction, and deletes `remove` with their chairs.
// `seen` is every chair these sections had when last read, and `paint` puts back price level paint an earlier call returned.
// Returns { ok: true, paint }, "locked" when a chair that would go is sold, given away or held, "stale" when somebody else added one, or false.
export async function putSections(seatMapId, { sections = [], seats = [], remove = [], seen = [], paint = [] }) {
  if (!seatMapId || !(sections.length || remove.length) || !isSupabaseConfigured()) return false;
  try {
    const { data, error } = await createClient().rpc("put_sections", {
      p_map: seatMapId,
      p_sections: sections.map(toPutSection),
      p_seats: seats.map(toPutSeat),
      p_delete: remove,
      p_seen: seen.map((s) => s.id ?? s),
      p_paint: paint,
    });
    if (error) {
      console.error("[seat_maps.putSections]", error.message);
      return isSeatInUse(error) ? "locked" : false;
    }
    if (data?.status === "ok") return { ok: true, paint: data.paint || [] };
    return data?.status === "locked" || data?.status === "stale" ? data.status : false;
  } catch (e) {
    console.error("[seat_maps.putSections]", e);
    return false;
  }
}

// Saves changes to one or more sections with their chairs, which keep their ids, labels, types and notes. `patches` are [{ id, patch }].
// Returns { before, after, paint } for undo (each side { sections, seats }), "locked", "stale", or false. Nothing changes unless it saves.
export async function saveSections(seatMapId, patches, aspect = "16/10") {
  const ids = (patches || []).map((p) => p.id);
  if (!seatMapId || !ids.length || !isSupabaseConfigured()) return false;
  try {
    const sb = createClient();
    const [{ data: rows, error }, { data: chairs, error: seatsError }] = await Promise.all([
      sb.from(SECTIONS).select("*").in("id", ids),
      selectAll(() => sb.from(SEATS).select("*").in("section_id", ids).order("id")),
    ]);
    if (error || seatsError) {
      console.error("[seat_maps.saveSections]", (error || seatsError).message);
      return false;
    }
    if (rows.length !== ids.length) return "stale";
    const before = { sections: rows.map(normalizeSection), seats: chairs.map(normalizeSeat) };
    const plans = before.sections.map((section) =>
      planSave(section, patches.find((p) => p.id === section.id).patch || {}, before.seats.filter((s) => s.sectionId === section.id), aspect),
    );
    const after = { sections: plans.map((p) => p.section), seats: plans.flatMap((p) => p.seats) };
    const result = await putSections(seatMapId, { ...after, seen: before.seats });
    return result?.ok ? { before, after, paint: result.paint } : result;
  } catch (e) {
    console.error("[seat_maps.saveSections]", e);
    return false;
  }
}

// Splits [{ section, seats }] into saves of about SAVE_CHUNK chairs, never cutting a section in two.
function inBatches(plans) {
  const batches = [];
  let size = Infinity;
  for (const plan of plans) {
    if (size + plan.seats.length > SAVE_CHUNK) {
      batches.push([]);
      size = 0;
    }
    batches.at(-1).push(plan);
    size += plan.seats.length;
  }
  return batches;
}

// Copies a seat map with its floor, sections and chairs into a new draft. Returns the new map, or null with nothing left behind.
export async function copySeatMap(id, { name, createdBy = null }) {
  if (!id || !isSupabaseConfigured()) return null;
  const from = await getSeatMap(id);
  if (!from) return null;
  const { venueId, projectId, config } = from;
  const made = await createSeatMap({ venueId, projectId, name, status: "Draft", config, createdBy });
  if (!made) return null;
  const copy = copyMap(from.sections, from.seats, made.id);
  for (const batch of inBatches(copy.sections.map((section) => ({ section, seats: copy.seats.filter((s) => s.sectionId === section.id) })))) {
    const result = await putSections(made.id, { sections: batch.map((plan) => plan.section), seats: batch.flatMap((plan) => plan.seats) });
    if (result?.ok) continue;
    await softDeleteSeatMap(made.id);
    return null;
  }
  return made;
}

// Lay every seated section's chairs out again from the geometry on the map, for maps whose chairs drifted from their blocks.
// Chairs are only moved or added, so sold seats are safe. Returns { sections, seats }, with `partial` when a later batch failed, or null.
export async function rebuildMapSeats(seatMapId, aspect = "16/10") {
  if (!seatMapId || !isSupabaseConfigured()) return null;
  try {
    const [sections, seats] = await Promise.all([listSections(seatMapId), listSeats(seatMapId)]);
    if (!sections || !seats) return null;

    const bySection = new Map(sections.map((s) => [s.id, []]));
    for (const seat of seats) bySection.get(seat.sectionId)?.push(seat);

    const batches = inBatches(sections.filter((s) => s.kind !== "ga").map((s) => planSave(s, {}, bySection.get(s.id), aspect)));

    const done = { sections: 0, seats: 0 };
    for (const batch of batches) {
      const chairs = batch.flatMap((plan) => plan.seats);
      const seen = batch.flatMap((plan) => bySection.get(plan.section.id));
      const result = await putSections(seatMapId, { sections: batch.map((plan) => plan.section), seats: chairs, seen });
      if (!result?.ok) return done.sections ? { ...done, partial: true } : null;
      done.sections += batch.length;
      done.seats += chairs.length;
    }
    return done;
  } catch (e) {
    console.error("[seat_maps.rebuild]", e);
    return null;
  }
}

// Write a whole generated bowl (lib/seating/bowl.js) in bulk: one insert for
// the sections, then one chunked insert for every chair. `replace` clears the
// map first, which is what "regenerate the bowl" means — the organiser has just
// chosen a different shape, so the old ring is meaningless.
//
// Returns { sections, seats }, `"locked"` when replacing would delete seats
// people have already been given, or null. Seats are inserted in chunks because
// a two-tier arena is comfortably tens of thousands of rows.
export async function createBowl(seatMapId, drafts, { replace = false, aspect = "16/10" } = {}) {
  if (!seatMapId || !drafts?.length || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();

    if (replace) {
      // Dropping the sections cascades all the way through seats to the
      // assignments hanging off them — so a map with live sales is off limits.
      const live = await countLiveAssignments({ seatMapId });
      if (live === null) return null;
      if (live > 0) return "locked";

      // Seats cascade from their section, so dropping the sections is enough.
      const { error } = await sb.from(SECTIONS).delete().eq("seat_map_id", seatMapId);
      if (error) {
        console.error("[seat_maps.createBowl]", error.message);
        return isSeatInUse(error) ? "locked" : null;
      }
    }

    const { data: sections, error: sectionError } = await sb
      .from(SECTIONS)
      .insert(drafts.map((d) => toSectionRow({ ...d, seatMapId })))
      .select("*");
    if (sectionError) {
      console.error("[seat_maps.createBowl]", sectionError.message);
      return null;
    }

    const created = (sections || []).map(normalizeSection);
    const seatRows = [];
    for (const section of created) {
      for (const seat of generateSeats(section, aspect)) {
        seatRows.push({
          seat_map_id: seatMapId,
          section_id: section.id,
          row_label: seat.rowLabel,
          seat_label: seat.seatLabel,
          x: seat.x,
          y: seat.y,
          kind: seat.kind,
        });
      }
    }

    const CHUNK = 1000;
    for (let i = 0; i < seatRows.length; i += CHUNK) {
      const { error } = await sb.from(SEATS).insert(seatRows.slice(i, i + CHUNK));
      if (error) {
        console.error("[seat_maps.createBowl]", error.message);
        // The sections exist and some chairs landed; report what got in rather
        // than pretending nothing happened.
        return { sections: created.length, seats: i, partial: true };
      }
    }

    return { sections: created.length, seats: seatRows.length };
  } catch (e) {
    console.error("[seat_maps.createBowl]", e);
    return null;
  }
}

// Create sections + seats from a parsed CSV manifest (lib/seating/csv.js).
// The manifest owns the LABELS; generate.js owns the POSITIONS. Sections stack
// down the canvas and a short row is centred against the widest row so a ragged
// export still reads as a room.
export async function importManifest(seatMapId, parsed, aspect = "16/10") {
  if (!seatMapId || !parsed?.sections?.length || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const count = parsed.sections.length;
    const bandHeight = 80 / count;
    let sectionCount = 0;
    let seatCount = 0;

    for (let i = 0; i < count; i += 1) {
      const parsedSection = parsed.sections[i];
      const created = await createSection({
        seatMapId,
        name: parsedSection.name,
        kind: "seated",
        x: 10,
        y: 10 + bandHeight * i,
        width: 80,
        height: bandHeight * 0.8,
        layout: parsedSection.layout,
        sortOrder: i,
      });
      if (!created) continue;
      sectionCount += 1;

      // Positions for a full rows x seatsPerRow grid, then take the middle
      // slice of each row so shorter rows sit centred rather than left-aligned.
      const grid = generateSeats(created, aspect);
      const perRow = created.layout.seatsPerRow || 0;
      const rows = [];
      parsedSection.rows.forEach((row, rowIndex) => {
        const offset = Math.floor((perRow - row.seats.length) / 2);
        row.seats.forEach((seat, seatIndex) => {
          const pos = grid[rowIndex * perRow + offset + seatIndex];
          if (!pos) return;
          rows.push({
            seat_map_id: seatMapId,
            section_id: created.id,
            row_label: seat.rowLabel,
            seat_label: seat.seatLabel,
            x: pos.x,
            y: pos.y,
            kind: seat.kind,
          });
        });
      });

      if (rows.length) {
        const { error } = await sb.from(SEATS).insert(rows);
        if (error) {
          console.error("[seat_maps.import]", error.message);
          continue;
        }
        seatCount += rows.length;
      }
    }

    return { sections: sectionCount, seats: seatCount };
  } catch (e) {
    console.error("[seat_maps.import]", e);
    return null;
  }
}
