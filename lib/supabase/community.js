"use client";

import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";
import { makeRecordsApi } from "./records";

// Polls, surveys and announcements (events.community_records), told apart by `module`.
const base = makeRecordsApi("community_records");

async function rpc(name, args) {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient().rpc(name, args);
    if (error) throw new Error(error.message);
    return data || [];
  } catch (e) {
    console.error(`[community.${name}]`, e.message);
    return null;
  }
}

export const communityApi = {
  ...base,
  // Each poll and survey comes with its real number of answers.
  async list(projectId, module) {
    const [records, counts] = await Promise.all([base.list(projectId, module), module === "announcement" ? [] : rpc("community_counts", { p_project: projectId })]);
    if (!records || !counts) return null;
    const byId = new Map(counts.map((c) => [c.record_id, Number(c.responses)]));
    return records.map((r) => ({ ...r, responses: byId.get(r.id) || 0 }));
  },
  // A new or copied one always starts as a draft, so a copy is never sent or opened by itself.
  create: async (input) => {
    const { votes, responses, ...config } = input.config || {};
    const saved = await base.create({ ...input, status: "Draft", config });
    return saved && { ...saved, responses: 0 };
  },
};

export const communityResults = (recordId) => rpc("community_results", { p_record: recordId });

export const RESPONSES_PAGE = 50;

// Individual answers, newest first: { rows, total }, or null.
export async function listResponses(recordId, { page = 0 } = {}) {
  if (!recordId || !isSupabaseConfigured()) return null;
  try {
    const { data, count, error } = await createClient().from("community_responses").select("id,name,email,answers,updated_at", { count: "exact" }).eq("record_id", recordId)
      .order("updated_at", { ascending: false }).order("id").range(page * RESPONSES_PAGE, page * RESPONSES_PAGE + RESPONSES_PAGE - 1);
    if (error) throw new Error(error.message);
    return { rows: data || [], total: count || 0 };
  } catch (e) {
    console.error("[community.responses]", e.message);
    return null;
  }
}
