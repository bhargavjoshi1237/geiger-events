"use client";

import { addScores, surveyScore } from "@/lib/analytics/scores";

import { createClient } from "./client";
import { communityApi, communityResults, listResponses } from "./community";
import { isSupabaseConfigured } from "./events";
import { messageStats, messageTotals, sumStats } from "./message_sends";
import { makeRecordsApi } from "./records";
import { selectAll } from "./select_all";

// Scheduled Reports are records; every other Analytics screen is one read of a report function in the database,
// which checks access and does the counting (supabase/migrations/20270101204500 to 205100).
export const analyticsApi = makeRecordsApi("analytics_records");

const REPORTS = {
  sales: ["report_sales", ["event", "days"]],
  attendance: ["report_attendance", ["event", "days"]],
  portfolio: ["report_portfolio", ["days"]],
  live: ["report_live", ["event"]],
  visits: ["report_visits", ["event", "days"]],
  engagement: ["report_engagement", ["event", "days"]],
  sponsors: ["report_sponsors", ["event"]],
  audience: ["report_audience", ["event"]],
  pace: ["report_pace", []],
  overview: ["report_overview", []],
};

// `eventId` "all" or empty means every event the person may see; `days` empty means all time. Null when it couldn't be read.
export async function loadReport(name, { projectId, eventId = "", days = null } = {}) {
  const [fn, takes] = REPORTS[name];
  if (!projectId || !isSupabaseConfigured()) return null;
  const args = { p_project: projectId };
  if (takes.includes("event")) args.p_event = eventId && eventId !== "all" ? eventId : null;
  if (takes.includes("days")) args.p_days = Number(days) || null;
  try {
    const { data, error } = await createClient().rpc(fn, args);
    if (error) {
      console.error(`[analytics.${name}]`, error.message);
      return null;
    }
    return data ?? null;
  } catch (e) {
    console.error(`[analytics.${name}]`, e);
    return null;
  }
}

// The events a report can be narrowed to, latest first.
export async function listReportEvents(projectId) {
  if (!projectId || !isSupabaseConfigured()) return [];
  try {
    const sb = createClient();
    const { data, error } = await selectAll(() =>
      sb.from("events").select("id,name,event_date").eq("project_id", projectId).is("deleted_at", null).order("event_date", { ascending: false, nullsFirst: false }).order("id"),
    );
    if (error) throw new Error(error.message);
    return (data || []).map((e) => ({ id: e.id, name: e.name || "Untitled event" }));
  } catch (e) {
    console.error("[analytics.events]", e.message);
    return [];
  }
}

// What the server knows about each scheduled report, by record id: when it last went out, or why it didn't.
export async function loadReportSchedule(projectId) {
  if (!projectId || !isSupabaseConfigured()) return new Map();
  const { data, error } = await createClient().rpc("report_schedule", { p_project: projectId });
  if (error) console.error("[analytics.schedule]", error.message);
  return new Map((data || []).map((row) => [row.record_id, row]));
}

const SENDERS = {
  campaign: ["campaigns", "Campaign"],
  sequence: ["campaign_assets", "Sequence"],
  workflow: ["workflows", "Workflow"],
  announcement: ["community_records", "Announcement"],
  follow: ["events", "New event news"],
};

// Email figures come from the message queue's own counts, the same ones Campaigns and Deliverability show.
export async function loadEmailReport({ projectId, days = 30 }) {
  if (!projectId || !isSupabaseConfigured()) return null;
  const [totals, ...stats] = await Promise.all([messageTotals(projectId, days), ...Object.keys(SENDERS).map((source) => messageStats(projectId, source))]);
  if (!totals || stats.some((s) => !s)) return null;
  const messages = await Promise.all(
    Object.entries(SENDERS).map(async ([source, [table, label]], i) => {
      const sums = [...sumStats(stats[i])].filter(([, s]) => s.sent > 0);
      if (!sums.length) return [];
      const names = new Map();
      const ids = sums.map(([id]) => id).filter(Boolean);
      for (let from = 0; from < ids.length; from += 100) {
        const { data, error } = await createClient().from(table).select(source === "campaign" ? "id,name,channel" : "id,name").in("id", ids.slice(from, from + 100));
        if (error) console.error("[analytics.email.names]", error.message);
        for (const row of data || []) names.set(row.id, row.channel && row.channel !== "email" ? null : row.name);
      }
      // A campaign has one channel, so text and push campaigns are left out by theirs.
      return sums.filter(([id]) => names.get(id) !== null).map(([id, s]) => ({ ...s, id: `${source}:${id}`, kind: label, name: names.get(id) || `Deleted ${label.toLowerCase()}` }));
    }),
  );
  return {
    days: totals.filter((r) => r.channel === "email"),
    messages: messages.flat().sort((a, b) => String(b.lastSentAt || "").localeCompare(String(a.lastSentAt || ""))),
  };
}

const SURVEYS_READ = 40;

// Every survey with its scores, plus the latest written answers of the ones answered last.
export async function loadSurveyReport({ projectId, eventId = "all" }) {
  const records = await communityApi.list(projectId, "survey");
  if (!records) return null;
  const chosen = records.filter((r) => eventId === "all" || r.config?.audience?.eventId === eventId);
  const answered = chosen.filter((r) => r.responses > 0);
  const read = answered.slice(0, SURVEYS_READ);
  const tallies = await Promise.all(read.map((r) => communityResults(r.id)));
  if (tallies.some((t) => !t)) return null;
  const surveys = read.map((record, i) => ({ record, ...surveyScore(record, tallies[i], record.responses) }));
  const pages = await Promise.all(surveys.slice(0, 5).map((s) => listResponses(s.record.id)));
  const comments = surveys.slice(0, 5).flatMap((s, i) =>
    (pages[i]?.rows || []).flatMap((row) =>
      s.questions.filter((q) => q.type === "text" && String(row.answers?.[q.id] || "").trim()).map((q) => ({ id: `${row.id}:${q.id}`, survey: s.record.name, question: q.text, answer: String(row.answers[q.id]), at: row.updated_at })),
    ),
  );
  comments.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return { count: chosen.length, left: answered.length - read.length, surveys, total: addScores(surveys), comments: comments.slice(0, 20) };
}
