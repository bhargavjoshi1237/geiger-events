"use client";

import { createClient } from "./client";

// Who is on which session. Row level security decides what the signed-in member may read; changes go through /api/conference/places.

export async function getSessionFigures(eventId) {
  try {
    const { data, error } = await createClient().rpc("session_figures", { p_event: eventId });
    if (error) throw error;
    return new Map((data || []).map((r) => [r.session_id, { going: Number(r.going) || 0, waiting: Number(r.waiting) || 0, attended: Number(r.attended) || 0 }]));
  } catch (e) {
    console.error("[agenda.figures]", e?.message || e);
    return null;
  }
}

export async function listSessionPeople(sessionId) {
  try {
    const { data, error } = await createClient().from("session_places").select("id,name,email,status,source,joined_at").eq("session_id", sessionId).neq("status", "cancelled").order("joined_at").limit(1000);
    if (error) throw error;
    return data || [];
  } catch (e) {
    console.error("[agenda.people]", e?.message || e);
    return null;
  }
}
