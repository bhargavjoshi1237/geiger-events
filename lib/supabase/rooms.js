"use client";

import { createClient } from "./client";
import { conferenceApi } from "./conference";
import { selectAll } from "./select_all";

// Who registered for a webinar or sits in a breakout room, and captions. Read only; changes go through /api/conference.
async function read(label, build) {
  try {
    const { data, error } = await build(createClient());
    if (error) throw error;
    return data ?? [];
  } catch (e) {
    console.error(`[rooms.${label}]`, e?.message || e);
    return null;
  }
}

export const roomFigures = (projectId) => read("figures", (sb) => sb.rpc("room_figures", { p_project: projectId })).then((rows) => rows && new Map(rows.map((r) => [r.room_id, Number(r.places) || 0])));
export const listRoomPeople = (roomId) => read("people", (sb) => selectAll(() => sb.from("room_places").select("id,email,name,created_at").eq("room_id", roomId).order("created_at").order("id")));
// What was bought or rented on its own. Checkouts nobody paid are left out.
export const listRoomSales = (recordId) => read("sales", (sb) => selectAll(() => sb.from("room_purchases").select("id,buyer_name,buyer_email,kind,rent_days,amount_minor,tax_minor,refunded_minor,currency,status,expires_at,paid_at,stripe_payment_intent_id").eq("record_id", recordId).neq("status", "open").order("paid_at", { ascending: false }).order("id")));
export const listCaptions = (projectId) => read("captions", (sb) => selectAll(() => sb.from("recording_captions").select("id,recording_id,source,language,status,error,words,confidence,seconds,shown,created_at").eq("project_id", projectId).order("created_at", { ascending: false }).order("id")));
export const getCaptionText = (id) => read("captions", (sb) => sb.from("recording_captions").select("vtt,transcript").eq("id", id).limit(1)).then((rows) => rows?.[0] || null);

// The records API with how many people hold a place beside each room.
export const roomsApi = {
  ...conferenceApi,
  async list(projectId, module) {
    const [rows, figures] = await Promise.all([conferenceApi.list(projectId, module), projectId ? roomFigures(projectId) : null]);
    return rows && rows.map((r) => ({ ...r, _places: figures?.get(r.id) || 0 }));
  },
};
