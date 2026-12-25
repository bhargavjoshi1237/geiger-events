"use client";

import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";

// Reads of events.workflow_runs for the browser. lib/workflows/run.js on the server writes them.

const TABLE = "workflow_runs";

// DB row -> camelCase view model the screen renders directly.
export function normalizeRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    workflowId: row.workflow_id ?? null,
    projectId: row.project_id ?? null,
    trigger: row.trigger ?? "",
    status: row.status ?? "Success",
    startedAt: row.started_at ?? null,
    finishedAt: row.finished_at ?? null,
    durationMs: Number(row.duration_ms ?? 0),
    stepsTotal: Number(row.steps_total ?? 0),
    stepsCompleted: Number(row.steps_completed ?? 0),
    error: row.error ?? "",
    context:
      row.context && typeof row.context === "object" && !Array.isArray(row.context)
        ? row.context
        : {},
    stepsLog: Array.isArray(row.steps_log) ? row.steps_log : [],
    createdAt: row.created_at ?? null,
    wakeAt: row.wake_at ?? null,
  };
}

// List a project's runs, newest first. Returns null when unconfigured / on
// error (screen shows empty state), or [] when configured with no rows.
export async function listWorkflowRuns(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(TABLE)
      .select("*")
      .eq("project_id", projectId)
      .order("started_at", { ascending: false })
      .limit(500);
    if (error) {
      console.error("[workflow_runs.list]", error.message);
      return null;
    }
    return (data || []).map(normalizeRun);
  } catch (e) {
    console.error("[workflow_runs.list]", e);
    return null;
  }
}

export async function getWorkflowRun(id) {
  if (!id || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const { data, error } = await sb
      .from(TABLE)
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) {
      console.error("[workflow_runs.get]", error.message);
      return null;
    }
    return normalizeRun(data);
  } catch (e) {
    console.error("[workflow_runs.get]", e);
    return null;
  }
}

// { total, Success, Failed, Running } over every run of the project, or null.
export async function workflowRunCounts(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const sb = createClient();
    const count = async (status) => {
      const query = sb.from(TABLE).select("id", { count: "exact", head: true }).eq("project_id", projectId);
      const { count: n, error } = await (status ? query.eq("status", status) : query);
      if (error) throw new Error(error.message);
      return n || 0;
    };
    const [total, Success, Failed, Running] = await Promise.all([count(), count("Success"), count("Failed"), count("Running")]);
    return { total, Success, Failed, Running };
  } catch (e) {
    console.error("[workflow_runs.counts]", e);
    return null;
  }
}
