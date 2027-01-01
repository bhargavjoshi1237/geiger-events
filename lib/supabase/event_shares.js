import { createClient } from "./client";
import { NOT_SET_UP, isSupabaseConfigured } from "./events";

// Links to an event's page before it is published, or to one of its versions. Anyone with a link can look; only the team makes and stops them.

// { token }, { absent: true } where links aren't set up yet, { missing: true } when the event or version is gone, or null when it failed.
export async function sharePage(eventId, versionId = null) {
  if (!isSupabaseConfigured()) return { absent: true };
  try {
    const { data, error } = await createClient().rpc("share_event_page", { p_event: eventId, p_version: versionId });
    if (!error) return data ?? null;
    if (NOT_SET_UP.includes(error.code)) return { absent: true };
    console.error("[event_shares.share]", error.message);
  } catch (e) {
    console.error("[event_shares.share]", e);
  }
  return null;
}

// Newest first. Empty when there are none, or when they can't be read.
export async function listShares(eventId) {
  if (!isSupabaseConfigured() || !eventId) return [];
  try {
    const { data, error } = await createClient().from("event_page_shares").select("id, token, version_id, created_at").eq("event_id", eventId).order("created_at", { ascending: false });
    if (!error) return data.map((share) => ({ id: share.id, token: share.token, versionId: share.version_id }));
    if (!NOT_SET_UP.includes(error.code)) console.error("[event_shares.list]", error.message);
  } catch (e) {
    console.error("[event_shares.list]", e);
  }
  return [];
}

export async function stopShare(id) {
  try {
    const { data, error } = await createClient().from("event_page_shares").delete().eq("id", id).select("id");
    if (error) console.error("[event_shares.stop]", error.message);
    return !error && data.length > 0;
  } catch (e) {
    console.error("[event_shares.stop]", e);
    return false;
  }
}
