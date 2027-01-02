import { recordById, rows } from "@/lib/conference/db";
import { UUID } from "@/lib/messaging/guard";
import { adminClient } from "@/lib/supabase/admin";

import { roomPlayer } from "./rooms.js";

const text = (v, max) => String(v || "").trim().slice(0, max);

// A recording whose public page is on, with only what the page shows. Null when it's off.
export async function publicRecording(id) {
  const sb = adminClient();
  if (!sb || !UUID.test(String(id || ""))) return null;
  const record = await recordById(sb, id, "recording");
  if (!record || record.config?.public !== true) return null;
  const c = record.config;
  const player = roomPlayer(c.videoUrl);
  if (player.type === "video") player.tracks = (await rows(sb.from("recording_captions").select("id,language").eq("recording_id", record.id).eq("status", "ready").eq("shown", true).order("created_at"), "captions")).map((t) => ({ id: t.id, language: t.language || "" }));
  return { id: record.id, name: record.name || "Recording", player, session: text(c.session, 200), speaker: text(c.speaker, 200), duration: text(c.duration, 40), recordedAt: text(c.recordedAt, 40), description: text(c.description, 6000), tags: (Array.isArray(c.tags) ? c.tags : []).map((t) => text(t, 60)).filter(Boolean).slice(0, 20) };
}

export async function publicCaptions(recordingId, captionsId) {
  if (!UUID.test(String(captionsId || "")) || !(await publicRecording(recordingId))) return null;
  const [found] = await rows(adminClient().from("recording_captions").select("vtt").eq("id", captionsId).eq("recording_id", recordingId).eq("status", "ready").eq("shown", true), "captions");
  return found?.vtt || null;
}
