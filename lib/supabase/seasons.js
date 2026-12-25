import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { selectAll } from "./select_all";
import { EMPTY_SEASON } from "@/lib/seasons/season";

// A series' season tickets, for organisers. Null or false when they couldn't be read or saved; the screen says so.

const COLUMNS = "id, name, description, event_ids, percent, max_seats, status, opens_at, closes_at, created_at";

const fromRow = (row) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  eventIds: row.event_ids || [],
  percent: Number(row.percent),
  maxSeats: row.max_seats,
  status: row.status,
  opensAt: row.opens_at,
  closesAt: row.closes_at,
});

const toRow = (season) => ({
  name: season.name,
  description: season.description,
  event_ids: season.eventIds,
  percent: season.percent,
  max_seats: season.maxSeats,
  status: season.status,
  opens_at: season.opensAt || null,
  closes_at: season.closesAt || null,
});

async function run(label, ask) {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data, error } = await ask(createClient());
    if (!error) return data;
    console.error(`[seasons.${label}]`, error.message);
  } catch (e) {
    console.error(`[seasons.${label}]`, e);
  }
  return null;
}

// Each with what it has sold: { orders, seats, amount, currency }.
export async function listSeasons(seriesId) {
  const rows = await run("list", (sb) => sb.from("season_tickets").select(COLUMNS).eq("series_id", seriesId).is("deleted_at", null).order("created_at"));
  if (!rows) return null;
  if (!rows.length) return [];
  const sold = await run("sold", (sb) => selectAll(() => sb.from("season_orders").select("id, season_id, seat_ids, amount, currency").in("season_id", rows.map((r) => r.id)).eq("status", "Booked").order("id")));
  if (!sold) return null;
  return rows.map((row) => {
    const own = sold.filter((s) => s.season_id === row.id);
    return {
      ...fromRow(row),
      sold: { orders: own.length, seats: own.reduce((n, s) => n + s.seat_ids.length, 0), amount: own.reduce((n, s) => n + Number(s.amount), 0), currency: own[0]?.currency || "" },
    };
  });
}

export async function createSeason({ projectId, seriesId, eventIds, name }) {
  const row = await run("create", (sb) => sb.from("season_tickets").insert({ ...toRow({ ...EMPTY_SEASON, name, eventIds }), project_id: projectId, series_id: seriesId }).select(COLUMNS).single());
  return row ? { ...fromRow(row), sold: { orders: 0, seats: 0, amount: 0, currency: "" } } : null;
}

export async function saveSeason(season) {
  return Boolean(await run("save", (sb) => sb.from("season_tickets").update(toRow(season)).eq("id", season.id).select("id").single()));
}

// Orders already sold keep their tickets.
export async function removeSeason(id) {
  return Boolean(await run("remove", (sb) => sb.from("season_tickets").update({ deleted_at: new Date().toISOString(), status: "Closed" }).eq("id", id).select("id").single()));
}
