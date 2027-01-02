import { adminClient } from "@/lib/supabase/admin";

const EMPTY = { liveNow: 0, uniqueViewers: 0, secondsWatched: 0 };

export async function touchPresence({ roomId, memberId, sessionKey, seconds = 0 }) {
  if (!roomId || !sessionKey) return false;
  const sb = adminClient();
  if (!sb) return false;
  try {
    const { error } = await sb.rpc("room_presence_touch", {
      p_room_id: roomId,
      p_member_id: memberId || null,
      p_session_key: sessionKey,
      p_seconds: Math.max(0, Math.round(Number(seconds) || 0)),
    });
    if (error) {
      console.error("[live.presence.touch]", error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.error("[live.presence.touch]", e);
    return false;
  }
}

// { roomId: { liveNow, uniqueViewers, secondsWatched } }. Pass a signed-in person's client to only count rooms in their projects.
export async function presenceStatsByRoom(roomIds, client = null) {
  const ids = [...new Set((roomIds || []).filter(Boolean))].slice(0, 1000);
  const sb = client || adminClient();
  if (!ids.length || !sb) return {};
  try {
    const { data, error } = await sb.rpc("room_stats", { p_rooms: ids });
    if (error) {
      console.error("[live.presence.stats]", error.message);
      return {};
    }
    return Object.fromEntries((data || []).map((r) => [r.room_id, { liveNow: Number(r.live_now) || 0, uniqueViewers: Number(r.unique_viewers) || 0, secondsWatched: Number(r.seconds_watched) || 0 }]));
  } catch (e) {
    console.error("[live.presence.stats]", e);
    return {};
  }
}

export async function roomPresenceStats(roomId, client = null) {
  if (!roomId) return { ...EMPTY };
  return (await presenceStatsByRoom([roomId], client))[roomId] || { ...EMPTY };
}
