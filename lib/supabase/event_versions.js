import { createClient } from "./client";
import { NOT_SET_UP, isSupabaseConfigured, normalizeEvent, toRow } from "./events";

// Versions of an event: kept by the database on every save, or put aside by a person. Never readable by visitors.
// Reads give null when they fail and { absent: true } where versions aren't set up yet. Writes give null when they fail, { refused } with the
// reason when it isn't allowed, { conflict: true } when the event changed since it was read, and { missing: true } when the version is gone.

async function call(name, args) {
  if (!isSupabaseConfigured()) return { absent: true };
  try {
    const { data, error } = await createClient().rpc(name, args);
    if (!error) return data ?? { missing: true };
    if (NOT_SET_UP.includes(error.code)) return { absent: true };
    console.error(`[event_versions.${name}]`, error.message);
    return null;
  } catch (e) {
    console.error(`[event_versions.${name}]`, e);
    return null;
  }
}

// { mark, versions, schedules }, newest version first. `mark` tells which version the live event is the same as.
export async function listVersions(eventId) {
  if (!eventId) return null;
  const found = await call("event_version_list", { p_event: eventId });
  return found?.missing ? null : found;
}

// What is live, what the event would be with this version live, and why that isn't possible ("" when it is).
export const getVersion = (id) => call("event_version_detail", { p_version: id });

// Keeps the event with these unsaved fields as a version. The live event isn't touched.
export async function saveVersion(eventId, { name = "", fields = {}, metadata = {} } = {}) {
  return call("save_event_version", { p_event: eventId, p_name: name.trim(), p_patch: { columns: toRow(fields), metadata } });
}

// `seen` is the mark of the live event the person was shown. Gives back { event } as it is saved now.
export async function makeVersionLive(id, seen) {
  const done = await call("make_event_version_live", { p_version: id, p_seen: seen });
  return done?.row ? { event: normalizeEvent(done.row) } : done;
}

// `starts` and `ends` are "2027-05-01T09:00" in the event's own time zone.
export const scheduleVersion = (id, seen, { starts, ends }) =>
  call("schedule_event_version", { p_version: id, p_seen: seen, p_starts: starts, p_ends: ends || null });

// Cancels it, stops it from going back, or takes a finished one off the list. False when it moved on meanwhile.
export async function cancelVersionSchedule(schedule) {
  return call("cancel_event_version_schedule", { p_schedule: schedule.id, p_state: schedule.state });
}

export const duplicateVersion = (id) => call("duplicate_event_version", { p_version: id });

export const deleteVersion = (id) => call("delete_event_version", { p_version: id });

export async function renameVersion(id, name) {
  if (!isSupabaseConfigured()) return false;
  try {
    const { data, error } = await createClient().from("event_versions").update({ name: name.trim() }).eq("id", id).select("id");
    if (error) console.error("[event_versions.rename]", error.message);
    return !error && data.length > 0;
  } catch (e) {
    console.error("[event_versions.rename]", e);
    return false;
  }
}
