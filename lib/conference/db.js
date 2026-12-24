import { selectAll } from "@/lib/supabase/select_all";

// Shared reads for the conference tools' server code.

export async function rows(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data ?? [];
}

const RECORD = "id,project_id,module,name,status,cover_url,config,metadata,starts_at,ends_at,created_at,updated_at,deleted_at";

// Conference records of one kind; `narrow` adds filters to the query.
export const records = (sb, projectId, module, narrow = (q) => q) =>
  rows(selectAll(() => narrow(sb.from("conference_records").select(RECORD).eq("project_id", projectId).eq("module", module).is("deleted_at", null)).order("id")), module);

export async function recordById(sb, id, module) {
  const { data, error } = await sb.from("conference_records").select(RECORD).eq("id", id).eq("module", module).is("deleted_at", null).maybeSingle();
  if (error) throw new Error(`${module}: ${error.message}`);
  return data || null;
}

export async function eventById(sb, id) {
  if (!id) return null;
  const { data, error } = await sb.from("events").select("*").eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw new Error(`event: ${error.message}`);
  return data || null;
}

// Changes some keys of a record's config without touching the rest. Tries again when someone else saved in between.
export async function mergeConfig(sb, id, module, change, extra = {}) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await recordById(sb, id, module);
    if (!row) return null;
    const config = { ...(row.config || {}), ...(typeof change === "function" ? change(row.config || {}, row) : change) };
    const { data, error } = await sb.from("conference_records").update({ config, ...(typeof extra === "function" ? extra(row) : extra) }).eq("id", id).eq("updated_at", row.updated_at).select(RECORD).maybeSingle();
    if (error) throw new Error(`${module}: ${error.message}`);
    if (data) return data;
  }
  throw new Error(`${module}: too many people are saving this at once`);
}

// Saves what came from outside the dashboard. The keys are remembered, so a dashboard opened earlier can't write its old copy over them.
export const savePortal = (sb, id, module, change, extra = {}) =>
  mergeConfig(sb, id, module, (c) => ({ ...change, portalKeys: [...new Set([...(Array.isArray(c.portalKeys) ? c.portalKeys : []), ...Object.keys(change), ...("cover_url" in extra ? ["@cover"] : []), ...("status" in extra ? ["@status"] : [])])], portalRev: (Number(c.portalRev) || 0) + 1 }), extra);
