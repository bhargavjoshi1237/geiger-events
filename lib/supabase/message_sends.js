import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";

// Reads of what was really sent (events.message_sends) and who opted out. Only the server writes these rows.

const COUNTS = ["people", "queued", "sent", "failed", "skipped", "delivered", "opened", "clicked", "bounced", "complained", "unsubscribed", "yes", "no", "maybe"];

const stat = (row) => ({
  sourceId: row.source_id,
  step: row.step || "",
  variant: row.variant || "",
  lastSentAt: row.last_sent_at ?? null,
  ...Object.fromEntries(COUNTS.map((k) => [k, Number(row[k]) || 0])),
});

async function rpc(fn, args, label) {
  if (!isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient().rpc(fn, args);
    if (error) {
      console.error(`[messages.${label}]`, error.message);
      return null;
    }
    return data || [];
  } catch (e) {
    console.error(`[messages.${label}]`, e);
    return null;
  }
}

// One entry per source, step and A/B version, or null when the read failed.
export async function messageStats(projectId, source, ids = null) {
  if (!projectId) return null;
  const rows = await rpc("message_stats", { p_project: projectId, p_source: source, p_ids: ids }, "stats");
  return rows && rows.map(stat);
}

// Adds the parts up, by source id or by whatever `keyOf` says.
export function sumStats(rows, keyOf = (r) => r.sourceId) {
  const out = new Map();
  for (const row of rows || []) {
    const key = keyOf(row);
    const sum = out.get(key) || { ...Object.fromEntries(COUNTS.map((k) => [k, 0])), lastSentAt: null };
    for (const k of COUNTS) sum[k] += row[k];
    if (row.lastSentAt && (!sum.lastSentAt || row.lastSentAt > sum.lastSentAt)) sum.lastSentAt = row.lastSentAt;
    out.set(key, sum);
  }
  return out;
}

export async function messageReasons(projectId, source, id) {
  const rows = await rpc("message_reasons", { p_project: projectId, p_source: source, p_id: id }, "reasons");
  return rows && rows.map((r) => ({ status: r.status, reason: r.reason, people: Number(r.people) || 0 }));
}

export async function messageTotals(projectId, days = 30) {
  if (!projectId) return null;
  const rows = await rpc("message_totals", { p_project: projectId, p_days: days }, "totals");
  return rows && rows.map((r) => ({ day: r.day, channel: r.channel, ...Object.fromEntries(COUNTS.filter((k) => k in r).map((k) => [k, Number(r[k]) || 0])) }));
}

const RECIPIENT = "id,name,address,channel,variant,step,status,reason,sent_at,delivered_at,opened_at,clicked_at,bounced_at,complained_at,unsubscribed_at,response,responded_at";
export const PAGE_SIZE = 25;

// One page of the people behind a source: { rows, total }, or null.
export async function listRecipients({ source, sourceId, filter = "all", search = "", page = 0 }) {
  if (!sourceId || !isSupabaseConfigured()) return null;
  try {
    let query = createClient().from("message_sends").select(RECIPIENT, { count: "exact" }).eq("source", source).eq("source_id", sourceId);
    if (["queued", "sent", "failed", "skipped"].includes(filter)) query = query.in("status", filter === "queued" ? ["queued", "sending"] : [filter]);
    else if (["yes", "no", "maybe"].includes(filter)) query = query.eq("response", filter);
    else if (filter === "opened") query = query.not("opened_at", "is", null);
    else if (filter === "clicked") query = query.not("clicked_at", "is", null);
    const term = search.trim().replace(/[%_,()\\"]/g, " ").trim();
    if (term) query = query.or(`address.ilike.%${term}%,name.ilike.%${term}%`);
    const { data, count, error } = await query.order("created_at", { ascending: false }).order("id").range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (error) {
      console.error("[messages.recipients]", error.message);
      return null;
    }
    return { rows: data || [], total: count || 0 };
  } catch (e) {
    console.error("[messages.recipients]", e);
    return null;
  }
}

export async function listOptouts(projectId, { search = "", page = 0 } = {}) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    let query = createClient().from("message_optouts").select("id,channel,address,reason,created_at", { count: "exact" }).eq("project_id", projectId);
    const term = search.trim().replace(/[%_]/g, "");
    if (term) query = query.ilike("address", `%${term}%`);
    const { data, count, error } = await query.order("created_at", { ascending: false }).range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (error) {
      console.error("[messages.optouts]", error.message);
      return null;
    }
    return { rows: data || [], total: count || 0 };
  } catch (e) {
    console.error("[messages.optouts]", e);
    return null;
  }
}

export async function getConnections(projectId) {
  if (!projectId || !isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient().from("connections").select("kind,status,info,last_error,checked_at,updated_at").eq("project_id", projectId);
    if (error) {
      console.error("[connections.list]", error.message);
      return null;
    }
    return Object.fromEntries((data || []).map((r) => [r.kind, { status: r.status, info: r.info || {}, lastError: r.last_error || "", checkedAt: r.checked_at }]));
  } catch (e) {
    console.error("[connections.list]", e);
    return null;
  }
}

const ENROLMENT = "id,name,email,phone,event_id,status,reason,step_index,next_run_at,created_at,finished_at";

// People in a sequence, newest first: { rows, total }, or null.
export async function listEnrolments(sequenceId, { status = "all", search = "", page = 0 } = {}) {
  if (!sequenceId || !isSupabaseConfigured()) return null;
  try {
    let query = createClient().from("sequence_enrolments").select(ENROLMENT, { count: "exact" }).eq("sequence_id", sequenceId);
    if (status !== "all") query = query.eq("status", status);
    const term = search.trim().replace(/[%_,()\\"]/g, " ").trim();
    if (term) query = query.or(`email.ilike.%${term}%,name.ilike.%${term}%`);
    const { data, count, error } = await query.order("created_at", { ascending: false }).order("id").range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (error) {
      console.error("[sequences.people]", error.message);
      return null;
    }
    return { rows: data || [], total: count || 0 };
  } catch (e) {
    console.error("[sequences.people]", e);
    return null;
  }
}

// sequence id -> { active, done, stopped }, or null.
export async function sequenceStats(projectId) {
  if (!projectId) return null;
  const rows = await rpc("sequence_stats", { p_project: projectId }, "sequences");
  return rows && Object.fromEntries(rows.map((r) => [r.sequence_id, { active: Number(r.active), done: Number(r.done), stopped: Number(r.stopped) }]));
}
