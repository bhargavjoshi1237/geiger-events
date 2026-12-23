"use client";

import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { selectAll } from "./select_all";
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
    return {
      ...normalizeSeatMap(data),
      sections: sections ?? [],
      seats: seats ?? [],
    };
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

// Deleting a section cascades to its seats and what hangs off them, so it returns "locked" while any is sold, comped or blocked.
export async function deleteSection(id) {
  if (!id || !isSupabaseConfigured()) return false;
  try {
    const live = await countLiveAssignments({ sectionId: id });
    if (live === null) return false;
    if (live > 0) return "locked";

    const sb = createClient();
    const { error } = await sb.from(SECTIONS).delete().eq("id", id);
    if (error) {
      console.error("[seat_maps.deleteSection]", error.message);
      return isSeatInUse(error) ? "locked" : false;
    }
    return true;
  } catch (e) {
    console.error("[seat_maps.deleteSection]", e);
    return false;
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

export async function updateSeat(id, patch) {
  if (!id || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(SEATS)
      .update(toSeatRow(patch))
      .eq("id", id)
      .select("*")
      .single();
    if (error) {
      console.error("[seat_maps.updateSeat]", error.message);
      return null;
    }
    return normalizeSeat(data);
  } catch (e) {
    console.error("[seat_maps.updateSeat]", e);
    return null;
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

// What saving `patch` on a section writes: the section row and every one of its chairs, new ones with their ids already set.
function planSave(before, patch, seats, aspect) {
  const after = { ...before, ...patch, layout: { ...before.layout, ...patch.layout } };
  // Rounded like the columns, so the chairs are laid on exactly the block that gets saved.
  for (const key of ["x", "y", "width", "height", "rotation"]) after[key] = round2(Number(after[key]) || 0);
  const plan = planSectionSeats(seats, before, after, aspect);
  const added = plan.add.map((seat) => ({
    ...seat,
    id: crypto.randomUUID(),
    seatMapId: before.seatMapId,
    sectionId: before.id,
  }));
  return {
    section: { ...after, layout: plan.layout },
    keep: plan.update,
    added,
    remove: plan.remove,
    seats: [...plan.update, ...added],
  };
}

// Writes planned sections with their chairs in one transaction: "ok", "locked", or false, with nothing written unless "ok".
async function writeSections(sb, seatMapId, plans) {
  const place = (seat) => ({ id: seat.id, row_label: seat.rowLabel, seat_label: seat.seatLabel, x: seat.x, y: seat.y });
  const { data, error } = await sb.rpc("save_section_seats", {
    p_map: seatMapId,
    p_sections: plans.map(({ section: s }) => ({
      id: s.id,
      kind: s.kind,
      x: s.x,
      y: s.y,
      width: s.width,
      height: s.height,
      rotation: s.rotation,
      layout: s.layout,
    })),
    p_keep: plans.flatMap((p) => p.keep.map(place)),
    p_add: plans.flatMap((p) => p.added.map((seat) => ({ ...place(seat), section_id: seat.sectionId }))),
    p_remove: plans.flatMap((p) => p.remove),
  });
  if (error) {
    console.error("[seat_maps.saveSections]", error.message);
    return isSeatInUse(error) ? "locked" : false;
  }
  if (data === "ok" || data === "locked") return data;
  console.error("[seat_maps.saveSections]", data);
  return false;
}

// Save a section's position, layout or kind together with its chairs, which keep their ids, labels and marks.
// Returns { section, seats }, "locked" when a chair it would remove is sold, comped or blocked, or false. Nothing changes unless it saves.
export async function saveSectionSeats(id, patch = {}, aspect = "16/10") {
  if (!id || !isSupabaseConfigured()) return false;
  try {
    const sb = createClient();
    const [{ data: row, error }, { data: seats, error: seatsError }] = await Promise.all([
      sb.from(SECTIONS).select("*").eq("id", id).single(),
      selectAll(() => sb.from(SEATS).select("*").eq("section_id", id).order("id")),
    ]);
    if (error || seatsError) {
      console.error("[seat_maps.saveSection]", (error || seatsError).message);
      return false;
    }
    const plan = planSave(normalizeSection(row), patch, seats.map(normalizeSeat), aspect);
    const result = await writeSections(sb, row.seat_map_id, [plan]);
    return result === "ok" ? { section: plan.section, seats: plan.seats } : result;
  } catch (e) {
    console.error("[seat_maps.saveSection]", e);
    return false;
  }
}

// Lay every seated section's chairs out again from the geometry on the map, for maps whose chairs drifted from their blocks.
// Chairs are only moved or added, so sold seats are safe. Returns { sections, seats }, with `partial` when a later batch failed, or null.
export async function rebuildMapSeats(seatMapId, aspect = "16/10") {
  if (!seatMapId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const [sections, seats] = await Promise.all([listSections(seatMapId), listSeats(seatMapId)]);
    if (!sections || !seats) return null;

    const bySection = new Map(sections.map((s) => [s.id, []]));
    for (const seat of seats) bySection.get(seat.sectionId)?.push(seat);

    const batches = [];
    let size = Infinity;
    for (const section of sections.filter((s) => s.kind !== "ga")) {
      const plan = planSave(section, {}, bySection.get(section.id), aspect);
      if (size + plan.seats.length > SAVE_CHUNK) {
        batches.push([]);
        size = 0;
      }
      batches.at(-1).push(plan);
      size += plan.seats.length;
    }

    const done = { sections: 0, seats: 0 };
    for (const batch of batches) {
      if ((await writeSections(sb, seatMapId, batch)) !== "ok") {
        return done.sections ? { ...done, partial: true } : null;
      }
      done.sections += batch.length;
      done.seats += batch.reduce((sum, plan) => sum + plan.seats.length, 0);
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
