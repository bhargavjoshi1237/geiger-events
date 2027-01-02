import { randomUUID } from "node:crypto";

import { adminClient } from "@/lib/supabase/admin";

import { MAX_OCCURRENCES, datesToCreate, normalizeRule, occurrenceRow, seriesRule } from "./recurrence.js";

const PER_ITEM = 60;
const EVENT = "id,project_id,name,status,type,event_date,event_time,venue,venue_id,address,city,timezone,capacity,visibility,organizer,summary,cover_url,gallery,is_listable,series_id,created_by,metadata";

async function must(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

// Dates already made from this source, deleted ones included, plus any other event of the series.
async function takenDates(sb, { sourceId, seriesId }) {
  const made = await must(sb.from("events").select("metadata->occurrence->>date").eq("metadata->occurrence->>sourceId", sourceId).limit(1000), "occurrences");
  const others = seriesId ? await must(sb.from("events").select("event_date").eq("series_id", seriesId).is("deleted_at", null).not("event_date", "is", null).limit(1000), "series events") : [];
  return [...made.map((row) => row.date), ...others.map((row) => row.event_date)];
}

// Which price each seat sells at lives outside the event's settings.
async function copySeatLevels(sb, fromId, toId) {
  for (let from = 0; ; from += 1000) {
    const rows = await must(sb.from("event_seat_levels").select("section_id,row_label,seat_id,level_id").eq("event_id", fromId).order("id").range(from, from + 999), "seat levels");
    if (rows.length) await must(sb.from("event_seat_levels").insert(rows.map((row) => ({ ...row, event_id: toId }))), "seat levels copy");
    if (rows.length < 1000) return;
  }
}

// An event's own card rules live outside its settings too; without a row it follows its project.
async function copyCardRules(sb, fromId, toId) {
  const rules = await must(sb.from("event_card_rules").select("project_id,card_rules,updated_by").eq("event_id", fromId).maybeSingle(), "card rules");
  if (rules) await must(sb.from("event_card_rules").insert({ ...rules, event_id: toId }), "card rules copy");
}

// Creates one event per missing date. A date another run has just made is skipped, not repeated.
async function createDates(sb, source, dates, options) {
  const created = [];
  for (const date of dates.slice(0, PER_ITEM)) {
    const row = occurrenceRow(source, date, { ...options, id: randomUUID() });
    const { error } = await sb.from("events").insert(row);
    if (error?.code === "23505") continue;
    if (error) throw new Error(`create ${date}: ${error.message}`);
    try {
      await copyCardRules(sb, source.id, row.id);
      if (source.metadata?.seating?.levels?.length) await copySeatLevels(sb, source.id, row.id);
    } catch (e) {
      // Without these the copy would sell at the wrong price or take cards the event refuses, so it goes, and the next run tries again.
      await must(sb.from("events").delete().eq("id", row.id), "undo copy");
      throw e;
    }
    created.push({ id: row.id, date, status: row.status });
  }
  return created;
}

// The coming dates of one repeating event. The event itself is the first of them.
export async function createEventDates(sb, event, now = new Date()) {
  const rule = normalizeRule(event.metadata?.recurring);
  if (!rule.active || !event.event_date || event.deleted_at || event.status === "Cancelled") return [];
  const taken = [event.event_date, ...(await takenDates(sb, { sourceId: event.id }))];
  const dates = datesToCreate(rule, event.event_date, { timezone: event.timezone, now, taken });
  return createDates(sb, event, dates, { sourceId: event.id, publish: rule.publish });
}

// The coming dates of a series, each copied from the event the organizer chose as the pattern.
export async function createSeriesDates(sb, series, now = new Date()) {
  const recurrence = series.settings?.recurrence || {};
  const rule = seriesRule(series.cadence, recurrence);
  if (!rule.active || !recurrence.anchorDate || !recurrence.templateEventId || series.deleted_at || series.status === "Ended") return [];
  const source = await must(sb.from("events").select(EVENT).eq("id", recurrence.templateEventId).eq("series_id", series.id).eq("project_id", series.project_id).is("deleted_at", null).maybeSingle(), "pattern event");
  if (!source || source.status === "Cancelled") return [];
  const taken = await takenDates(sb, { sourceId: series.id, seriesId: series.id });
  const dates = datesToCreate(rule, recurrence.anchorDate, { timezone: source.timezone, now, taken });
  return createDates(sb, source, dates, { sourceId: series.id, seriesId: series.id, publish: rule.publish });
}

export const loadRepeatingEvent = (sb, id) => must(sb.from("events").select(`${EVENT},deleted_at`).eq("id", id).is("deleted_at", null).maybeSingle(), "event");
export const loadSeries = (sb, id) => must(sb.from("event_series").select("id,project_id,cadence,status,settings,deleted_at").eq("id", id).is("deleted_at", null).maybeSingle(), "series");

// Tops up every repeating event and series to the dates it should have by now. Safe to run twice or late.
export async function runRecurringEvents({ now = new Date(), budgetMs = 40_000 } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const until = Date.now() + budgetMs;
  const counts = { created: 0, failed: 0 };
  const work = async (label, items, create) => {
    for (const item of items) {
      if (Date.now() > until) return;
      try {
        counts.created += (await create(sb, item, now)).length;
      } catch (e) {
        counts.failed += 1;
        console.error(`[recurring.${label}]`, item.id, e);
      }
    }
  };
  for (let from = 0; Date.now() < until; from += MAX_OCCURRENCES) {
    const rows = await must(sb.from("events").select(EVENT).eq("metadata->recurring->>active", "true").is("deleted_at", null).order("id").range(from, from + MAX_OCCURRENCES - 1), "repeating events");
    await work("event", rows, createEventDates);
    if (rows.length < MAX_OCCURRENCES) break;
  }
  const series = await must(sb.from("event_series").select("id,project_id,cadence,status,settings").eq("settings->recurrence->>active", "true").is("deleted_at", null).order("id").limit(1000), "repeating series");
  await work("series", series, createSeriesDates);
  return counts;
}
