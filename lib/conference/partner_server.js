import { scanQuery } from "@/lib/checkin/scan";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";

import { eventById, recordById, records, rows, savePortal } from "./db.js";
import { listFiles, publicFile } from "./files.js";
import { ensureLink, linkPath, markSent } from "./links.js";
import { eventFacts, organizerName, p, sendConferenceEmail } from "./mail.js";

const BOOTH = "id,event_id,status,exhibitor_name,exhibitor_email,released_at,booth:hall_booths(code,name)";
const lower = (v) => String(v || "").trim().toLowerCase();

export const partnerById = async (sb, id) => (await recordById(sb, id, "sponsor")) || recordById(sb, id, "exhibitor");
export const boothsAt = (sb, eventId) => rows(sb.from("booth_assignments").select(BOOTH).eq("event_id", eventId).is("released_at", null).neq("status", "blocked").limit(1000), "booths");

const boothsOf = async (sb, partner, eventId) => {
  const c = partner.config || {};
  return (await boothsAt(sb, eventId)).filter((b) => b.id === c.assignmentId || (c.contactEmail && lower(b.exhibitor_email) === lower(c.contactEmail)));
};

// The events a sponsor or exhibitor takes part in, nearest first. An exhibitor whose booth was given up takes part in none.
export async function partnerEvents(sb, partner) {
  if (partner.module === "exhibitor") {
    const event = await eventById(sb, partner.config?.eventId);
    return event && event.project_id === partner.project_id && (await boothsOf(sb, partner, event.id)).length ? [event] : [];
  }
  const found = await rows(sb.from("events").select("*").eq("project_id", partner.project_id).is("deleted_at", null).contains("metadata", { sponsorIds: [partner.id] }).order("event_date").limit(50), "events");
  const today = new Date().toISOString().slice(0, 10);
  return [...found.filter((e) => !e.event_date || String(e.event_date).slice(0, 10) >= today), ...found.filter((e) => e.event_date && String(e.event_date).slice(0, 10) < today).reverse()];
}
export const partnerEvent = async (sb, partner) => (await partnerEvents(sb, partner))[0] || null;

const LEAD = "id,event_id,attendee_name,contact,metadata,captured_at,created_at";
const leadView = (l) => ({ id: l.id, eventId: l.event_id, name: l.attendee_name, email: l.contact?.email || "", phone: l.contact?.phone || "", company: l.contact?.company || "", title: l.contact?.title || "", message: l.contact?.notes || "", note: l.metadata?.partnerNote || "", source: l.metadata?.source || "", at: l.captured_at || l.created_at });

export async function partnerLeads(sb, partnerId) {
  return (await rows(sb.from("checkin_leads").select(LEAD).eq("partner_id", partnerId).is("deleted_at", null).order("created_at", { ascending: false }).limit(1000), "leads")).map(leadView);
}

export async function setLeadNote(sb, partnerId, leadId, note) {
  const [lead] = await rows(sb.from("checkin_leads").select("id,metadata").eq("id", leadId).eq("partner_id", partnerId).is("deleted_at", null), "lead");
  if (!lead) return { error: "That lead wasn't found.", status: 404 };
  await rows(sb.from("checkin_leads").update({ metadata: { ...(lead.metadata || {}), partnerNote: String(note || "").trim().slice(0, 1000) } }).eq("id", lead.id), "lead note");
  return { leads: await partnerLeads(sb, partnerId) };
}

// Everything on a sponsor's or exhibitor's own page.
export async function partnerPage(sb, link) {
  const partner = await partnerById(sb, link.subject_id);
  if (!partner) return null;
  const c = partner.config || {};
  const [events, files, leads, figures, pack] = await Promise.all([
    partnerEvents(sb, partner), listFiles(sb, partner.id), partnerLeads(sb, partner.id),
    rows(sb.rpc("partner_figures", { p_project: partner.project_id, p_records: [partner.id] }), "figures"),
    c.packageId ? recordById(sb, c.packageId, "package") : null,
  ]);
  const shown = [];
  for (const event of events.slice(0, 5)) {
    const booths = await boothsOf(sb, partner, event.id);
    shown.push({ id: event.id, name: event.name || "Event", when: eventWhen(event), where: eventWhere(event), booths: booths.map((b) => b.booth?.code || b.booth?.name).filter(Boolean), expo: event.metadata?.expoPage?.published === true });
  }
  return {
    organizer: await organizerName(sb, partner.project_id, events[0]), events: shown,
    view: {
      name: partner.name, kind: partner.module, logo: partner.cover_url || "", note: c.portalNote || "",
      description: c.description || "", website: c.website || "", contactName: c.contactName || "", contactPhone: c.contactPhone || "",
      ctaLabel: c.ctaLabel || "", ctaUrl: c.ctaUrl || "", videoUrl: c.videoUrl || "",
      resources: (Array.isArray(c.resources) ? c.resources : []).map((r) => (typeof r === "string" ? { label: r, url: "" } : { label: r?.label || "", url: r?.url || "" })), reps: Array.isArray(c.reps) ? c.reps : [],
      benefits: [...new Set([...(Array.isArray(pack?.config?.benefits) ? pack.config.benefits : []), ...(Array.isArray(c.benefits) ? c.benefits : [])])], packageName: pack?.name || "",
      files: files.map(publicFile), leads, visits: Number(figures[0]?.visits) || 0,
    },
  };
}

export const savePartner = (sb, partner, change, extra) => savePortal(sb, partner.id, partner.module, { ...change, lastReplyAt: new Date().toISOString() }, extra);

const REFUSED = { code: "That code isn't complete. Scan it again or type the eight characters under it.", nobody: "No guest at this event has that code.", partner: "This page isn't open any more." };

// Turns a guest's badge or ticket into a lead for this partner. Only for an event they take part in.
export async function scanLead(sb, partner, eventId, code) {
  if (!(await partnerEvents(sb, partner)).some((e) => e.id === eventId)) return { error: "Choose the event first." };
  const result = await rows(sb.rpc("capture_lead", { p_partner: partner.id, p_event: eventId, p_code: scanQuery(String(code || "").slice(0, 500)).query }), "scan");
  if (result.error) return { error: REFUSED[result.error] || REFUSED.nobody, status: 404 };
  return { lead: { id: result.id, name: result.name || "Guest", isNew: result.new }, leads: await partnerLeads(sb, partner.id) };
}

// The exhibitor record behind a booth, made the first time someone opens or sends its page. One company with several booths keeps one page.
export async function ensureExhibitor(sb, assignmentId) {
  const [a] = await rows(sb.from("booth_assignments").select("id,event_id,exhibitor_name,exhibitor_email,status,released_at").eq("id", assignmentId), "booth");
  if (!a || a.released_at || a.status === "blocked") return null;
  const event = await eventById(sb, a.event_id);
  if (!event) return null;
  const email = lower(a.exhibitor_email);
  const mine = await records(sb, event.project_id, "exhibitor", (q) => q.eq("config->>eventId", event.id));
  const found = mine.find((r) => r.config?.assignmentId === a.id) || (email && mine.find((r) => lower(r.config?.contactEmail) === email));
  if (found) return found;
  const [made] = await rows(sb.from("conference_records").insert({ project_id: event.project_id, module: "exhibitor", name: a.exhibitor_name || email || "Exhibitor", status: "Active", config: { eventId: event.id, assignmentId: a.id, contactEmail: email } }).select("id,project_id,module,name,status,cover_url,config"), "exhibitor");
  return made;
}

export async function emailPartner(sb, partner, { userId, request, kind = "invite" }) {
  const email = lower(partner.config?.contactEmail);
  if (!email) return { error: "Add the contact's email address first." };
  const event = await partnerEvent(sb, partner);
  const link = await ensureLink(sb, { projectId: partner.project_id, kind: "partner", subjectId: partner.id, event, email, userId });
  const organizer = await organizerName(sb, partner.project_id, event);
  const at = event ? ` at ${event.name}` : "";
  const result = await sendConferenceEmail({
    projectId: partner.project_id, notification: "sponsor_confirmation", to: email, organizer,
    mail: {
      subject: kind === "remind" ? `Your page${at} needs a few details` : `Your ${partner.module === "exhibitor" ? "stand" : "sponsorship"}${at}`, name: partner.config?.contactName || partner.name,
      body: p(`${organizer} has set up a page for ${partner.name}${at}.`) + (event ? eventFacts(event) : "") + p("Add your logo, description, video and links, and collect the details of people who visit you."),
      cta: { url: `${guestBaseUrl(request)}${linkPath(link)}`, label: "Open your page" }, footer: "Anyone with this link can edit your page and see your leads, so share it only with your team.",
    },
  });
  if (result.skipped) return { error: "This email is switched off under Settings, Notifications. Copy the link and send it yourself." };
  if (!result.ok) return { error: "The email couldn't be sent. Copy the link and send it yourself, or try again." };
  await markSent(sb, link);
  return { sent: true };
}
