import { eventEndWall, eventOfRow } from "@/lib/events/when";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { eventWhen } from "@/lib/guest_emails/copy";
import { dateToWall, safeZone } from "@/lib/meetings/time";
import { mapLimit } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";
import { selectAll } from "@/lib/supabase/select_all";
import { certificateCode } from "@/lib/workspace/documents/model";
import { renderPdf } from "@/lib/workspace/documents/render";

import { certificateBlocks, earned } from "./certificates.js";
import { eventById, mergeConfig, records, rows } from "./db.js";
import { eventFacts, organizerName, p, sendConferenceEmail } from "./mail.js";

const COLUMNS = "id,project_id,event_id,template_id,email,holder,code,title,body,hours,accrediting_body,issued_at,mailed_at,revoked_at,revoked_reason";
const HOUR = 3_600_000;

export const certificatesOf = (sb, templateId) => rows(selectAll(() => sb.from("event_certificates").select(COLUMNS).eq("template_id", templateId).order("issued_at", { ascending: false }).order("id")), "certificates");

// Who has earned this certificate at its event, and who already holds it.
export async function candidates(sb, template) {
  const event = await eventById(sb, template.config?.eventId);
  if (!event || event.project_id !== template.project_id) return { error: "Choose the event this certificate is for first, and save." };
  const [people, sessions, issued] = await Promise.all([
    rows(sb.rpc("event_attendance_people", { p_event: event.id }), "attendance"),
    records(sb, template.project_id, "session", (q) => q.eq("config->>eventId", event.id)), certificatesOf(sb, template.id),
  ]);
  const holders = new Set(issued.filter((c) => !c.revoked_at && c.event_id === event.id).map((c) => c.email));
  const list = earned(template, Array.isArray(people) ? people : [], sessions);
  return { event, issued, waiting: list.filter((x) => !holders.has(x.email)), earned: list.length, checkedIn: Array.isArray(people) ? people.length : 0 };
}

// Issues to everyone who earned it and doesn't have it yet. Running it twice changes nothing.
export async function issueCertificates(sb, template, { userId = null, mail = true } = {}) {
  if (template.status !== "Active") return { error: "Set this certificate to Active first, and save." };
  const found = await candidates(sb, template);
  if (found.error) return found;
  let issued = 0;
  for (let i = 0; i < found.waiting.length; i += 200) {
    const batch = found.waiting.slice(i, i + 200).map((x) => ({
      project_id: template.project_id, event_id: found.event.id, template_id: template.id, email: x.email, holder: x.name.slice(0, 200), code: certificateCode(), title: template.name.slice(0, 200),
      body: String(template.config?.description || "").slice(0, 2000), hours: x.hours, accrediting_body: String(template.config?.accreditingBody || "").slice(0, 200), issued_by: userId, mail_wanted: mail,
    }));
    const all = await sb.from("event_certificates").insert(batch);
    if (!all.error) {
      issued += batch.length;
      continue;
    }
    // Someone else issued one of these a moment ago, so go one by one and skip it.
    for (const row of batch) {
      const { error } = await sb.from("event_certificates").insert(row);
      if (error && error.code !== "23505") throw new Error(`certificate: ${error.message}`);
      if (!error) issued += 1;
    }
  }
  return { issued };
}

export async function revokeCertificate(sb, template, id, reason) {
  const why = String(reason || "").trim().slice(0, 500);
  if (!why) return { error: "Say why it's revoked. The check page shows the reason." };
  const done = await rows(sb.from("event_certificates").update({ revoked_at: new Date().toISOString(), revoked_reason: why }).eq("id", id).eq("template_id", template.id).is("revoked_at", null).select("id"), "revoke");
  return done.length ? { revoked: true } : { error: "That certificate is already revoked." };
}

export async function remailCertificate(sb, template, id) {
  const done = await rows(sb.from("event_certificates").update({ mail_wanted: true, mailed_at: null, mail_lease: null }).eq("id", id).eq("template_id", template.id).is("revoked_at", null).select("id"), "remail");
  return done.length ? { queued: true } : { error: "That certificate was revoked." };
}

// The PDF behind a code, or null when there's no valid certificate.
export async function certificatePdf(eventId, code) {
  const sb = adminClient();
  if (!sb) return null;
  const [c] = await rows(sb.from("event_certificates").select(COLUMNS).eq("event_id", eventId).eq("code", code).is("revoked_at", null), "certificate");
  if (!c) return null;
  const event = await eventById(sb, c.event_id);
  const { bytes } = await renderPdf({
    title: c.title, page: { size: "A4", orientation: "landscape", margin: 20 },
    blocks: certificateBlocks({ title: c.title, holder: c.holder, body: c.body, hours: Number(c.hours), accreditingBody: c.accrediting_body, eventName: event?.name || "the event", eventWhen: event ? eventWhen(event) : "", issuedAt: c.issued_at, code: c.code, url: `${guestBaseUrl()}/e/${c.event_id}/verify/${c.code}` }),
    loadImage: async () => { throw new Error("no images"); },
  });
  return { bytes, name: `${c.title} - ${c.holder}.pdf`.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ") };
}

// Every few minutes: certificates that issue themselves once their event is over, then the emails.
export async function runCertificates({ now = new Date(), budgetMs = 40_000, request } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const until = Date.now() + budgetMs * 0.8;
  let issued = 0;
  const auto = await rows(selectAll(() => sb.from("conference_records").select("id,project_id,module,name,status,config").eq("module", "certificate").eq("status", "Active").eq("config->>autoIssue", "true").is("deleted_at", null).order("id")), "certificates");
  for (const template of auto.filter((t) => t.config?.eventId && t.config.autoIssuedFor !== t.config.eventId)) {
    if (Date.now() > until) break;
    const event = await eventById(sb, template.config.eventId);
    const last = event ? eventEndWall(eventOfRow(event))?.date || String(event.event_date || "").slice(0, 10) : "";
    // The day after, so late scans on the last evening count too.
    if (!last || dateToWall(now, safeZone(event.timezone)).date <= last) continue;
    issued += (await issueCertificates(sb, template)).issued || 0;
    await mergeConfig(sb, template.id, "certificate", { autoIssuedFor: template.config.eventId });
  }

  const free = new Date(now.getTime() - HOUR / 4).toISOString();
  const due = await rows(sb.from("event_certificates").select("id").eq("mail_wanted", true).is("mailed_at", null).is("revoked_at", null).or(`mail_lease.is.null,mail_lease.lt.${free}`).order("issued_at").limit(200), "due");
  if (!due.length) return { ok: true, issued, sent: 0 };
  const claimed = await rows(sb.from("event_certificates").update({ mail_lease: now.toISOString() }).in("id", due.map((d) => d.id)).or(`mail_lease.is.null,mail_lease.lt.${free}`).select(COLUMNS), "claim");
  const events = new Map();
  for (const id of new Set(claimed.map((c) => c.event_id))) {
    const event = await eventById(sb, id);
    if (event) events.set(id, { event, organizer: await organizerName(sb, event.project_id, event) });
  }
  let sent = 0;
  await mapLimit(claimed, 5, async (c) => {
    const found = events.get(c.event_id);
    if (!found || Date.now() > until) return;
    const page = `${guestBaseUrl(request)}/e/${c.event_id}/verify/${c.code}`;
    const result = await sendConferenceEmail({
      projectId: c.project_id, notification: "certificate_issued", to: c.email, organizer: found.organizer, key: `certificate-${c.id}-${new Date(c.issued_at).getTime()}`,
      mail: { subject: `Your certificate from ${found.event.name}`, name: c.holder, body: p(`Here is your certificate “${c.title}”.`) + eventFacts(found.event) + p(`Anyone can check it with the code ${c.code}.`), cta: { url: page, label: "Open your certificate" }, footer: "" },
    });
    // A project that switched this email off still counts as handled; the certificate itself is there.
    if (result.ok || result.skipped) await rows(sb.from("event_certificates").update({ mailed_at: new Date().toISOString() }).eq("id", c.id), "mailed");
    if (result.ok) sent += 1;
  });
  return { ok: true, issued, sent };
}
