import { createHash } from "node:crypto";

import { sendNotificationEmail } from "@/lib/email/notifications";
import { signedId } from "@/lib/events/page_access/signed_id";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { sendOutcome } from "@/lib/guest_emails/rules";
import { loadSenders } from "@/lib/messaging/context";
import { adminClient } from "@/lib/supabase/admin";
import { selectAll } from "@/lib/supabase/select_all";

import { daysBetween } from "./figures.js";
import { reportMessage } from "./report_email.js";
import { cleanRecipients, reportToSend } from "./schedule.js";

export const FILE_DAYS = 30;
export const FILE_PURPOSE = "report-file";
const DAY = 86_400_000;

// Puts every report that is due in line, once per period however often this runs.
async function planReports(sb, now) {
  const { data: records, error } = await selectAll(() =>
    sb.from("analytics_records").select("id,project_id,status,config,saved_by,saved_at").eq("module", "report").eq("status", "Active").not("saved_by", "is", null).is("deleted_at", null).order("id"),
  );
  if (error) throw new Error(error.message);
  const zones = new Map();
  let planned = 0;
  for (const record of records) {
    if (!record.project_id) continue;
    if (!zones.has(record.project_id)) {
      const { data, error: zoneError } = await sb.rpc("report_schedule", { p_project: record.project_id });
      if (zoneError) throw new Error(zoneError.message);
      zones.set(record.project_id, data?.[0]?.zone);
    }
    const due = reportToSend(record, zones.get(record.project_id), now);
    if (!due) continue;
    const row = { record_id: record.id, project_id: record.project_id, period_from: due.from, period_to: due.to, recipients: cleanRecipients(record.config.recipients) };
    const { data, error: insertError } = await sb.from("report_sends").upsert(row, { onConflict: "record_id,period_to", ignoreDuplicates: true }).select("id");
    if (insertError) throw new Error(insertError.message);
    planned += data?.length || 0;
  }
  return planned;
}

async function sendOne(sb, send, { baseUrl }) {
  const { data: record } = await sb.from("analytics_records").select("id,name,status,config,saved_by").eq("id", send.record_id).is("deleted_at", null).maybeSingle();
  if (!record || record.status !== "Active") return { status: "failed", last_error: "The report was paused or deleted before it went out." };
  const days = daysBetween(send.period_from, send.period_to) + 1;
  const { data: report, error } = await sb.rpc("scheduled_report", { p_record: record.id, p_days: days, p_to: send.period_to });
  if (error?.code === "42501") return { status: "failed", last_error: "The person who saved this report can no longer see these figures. Save it again to restart it." };
  if (error) throw new Error(error.message);

  const [senders, saver, event] = await Promise.all([
    loadSenders(sb, [send.project_id]),
    sb.auth.admin.getUserById(record.saved_by),
    record.config.eventId && record.config.eventId !== "all" ? sb.from("events").select("name").eq("id", record.config.eventId).eq("project_id", send.project_id).maybeSingle() : null,
  ]);
  const user = saver?.data?.user;
  const message = reportMessage({
    title: record.name,
    type: record.config.type,
    from: send.period_from,
    to: send.period_to,
    report,
    projectName: senders.get(send.project_id)?.name || "",
    eventName: event?.data?.name || "",
    sender: user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email || "",
    openUrl: baseUrl,
  });
  // The file is kept with the row, so the link always gives the figures the email shows.
  const { error: fileError } = await sb.from("report_sends").update({ file: message.file || null, file_name: message.fileName || null }).eq("id", send.id);
  if (fileError) throw new Error(fileError.message);
  const html = message.html(message.file ? `${baseUrl}/api/reports/${signedId(FILE_PURPOSE, send.id)}` : "");

  const done = new Set(send.sent_to || []);
  let trouble = null;
  for (const to of cleanRecipients(send.recipients)) {
    if (done.has(to)) continue;
    const result = await sendNotificationEmail({
      projectId: send.project_id,
      notification: "sales_digest",
      template: "events.sales_digest",
      to,
      subject: message.subject,
      html,
      replyTo: user?.email || undefined,
      idempotencyKey: `report:${send.id}:${createHash("sha256").update(to).digest("hex").slice(0, 16)}`,
    });
    if (result.skipped) return { status: "failed", last_error: "Scheduled reports are switched off under Settings, Notifications." };
    if (result.ok) {
      done.add(to);
      await sb.from("report_sends").update({ sent_to: [...done] }).eq("id", send.id);
    } else trouble = result;
  }
  return sendOutcome(trouble || { ok: true }, send.attempts);
}

// The job: plans what is due, sends it, and drops files older than their link.
export async function runScheduledReports({ now = new Date(), budgetMs = 40_000, request = null } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const until = Date.now() + budgetMs * 0.8;
  const counts = { planned: await planReports(sb, now), sent: 0, queued: 0, failed: 0 };
  while (Date.now() < until) {
    const { data: sends, error } = await sb.rpc("claim_report_sends", { p_limit: 3 });
    if (error) return { ok: false, error: error.message, ...counts };
    if (!sends?.length) break;
    for (const send of sends) {
      let outcome;
      try {
        outcome = await sendOne(sb, send, { baseUrl: guestBaseUrl(request) });
      } catch (e) {
        console.error("[reports.send]", send.id, e);
        outcome = sendOutcome({ ok: false, error: e?.message }, send.attempts);
      }
      const { last_error: reason, status, sent_at: sentAt = null, send_after: later } = outcome;
      const { error: saveError } = await sb.from("report_sends").update({ status, error: reason, sent_at: sentAt, lease_until: null, ...(later ? { send_after: later } : {}) }).eq("id", send.id);
      if (saveError) console.error("[reports.record]", saveError.message);
      counts[status] = (counts[status] || 0) + 1;
    }
  }
  const { error: trimError } = await sb.from("report_sends").update({ file: null }).not("file", "is", null).lt("created_at", new Date(now.getTime() - FILE_DAYS * DAY).toISOString());
  if (trimError) console.error("[reports.trim]", trimError.message);
  return { ok: true, ...counts };
}
