"use client";

import { createClient } from "./client";

// Links to people's own pages, the files they sent, and what their stands collected. Read only; changes go through /api/conference.
async function read(label, build) {
  try {
    const { data, error } = await build(createClient());
    if (error) throw error;
    return data ?? [];
  } catch (e) {
    console.error(`[conference.${label}]`, e?.message || e);
    return null;
  }
}

const LINK = "id,kind,subject_id,version,email,expires_at,revoked_at,sent_at,opened_at";
const FILE = "id,record_id,purpose,name,size,uploaded_by,ready_at,created_at";

export const getLink = (kind, subjectId) => read("link", (sb) => sb.from("conference_links").select(LINK).eq("kind", kind).eq("subject_id", subjectId).limit(1)).then((rows) => rows && (rows[0] || {}));
export const listLinks = (projectId, kind) => read("links", (sb) => sb.from("conference_links").select(LINK).eq("project_id", projectId).eq("kind", kind).limit(1000));
export const listRecordFiles = (recordId) => read("files", (sb) => sb.from("conference_files").select(FILE).eq("record_id", recordId).not("ready_at", "is", null).order("created_at"));
export const listProjectFiles = (projectId) => read("files", (sb) => sb.from("conference_files").select(FILE).eq("project_id", projectId).not("ready_at", "is", null).limit(1000));
export const partnerFigures = (projectId) => read("figures", (sb) => sb.rpc("partner_figures", { p_project: projectId })).then((rows) => rows && new Map(rows.map((r) => [r.record_id, { visits: Number(r.visits) || 0, leads: Number(r.leads) || 0 }])));
