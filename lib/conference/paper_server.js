import { eventGate } from "@/lib/events/page_access/server";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";
import { dateToWall, safeZone } from "@/lib/meetings/time";
import { adminClient } from "@/lib/supabase/admin";

import { eventById, mergeConfig, recordById, records, rows, savePortal } from "./db.js";
import { listFiles, publicFile } from "./files.js";
import { ensureLink, linkPath, markSent } from "./links.js";
import { eventFacts, organizerName, p, sendConferenceEmail } from "./mail.js";
import { DECISIONS, authorStatus, callIsOpen, callOf, canEditPaper } from "./papers.js";

export const todayAt = (event) => dateToWall(new Date(), safeZone(event.timezone)).date;

// Whether this visitor may open an event's call for papers. Authors aren't guests yet, so a locked event still takes proposals.
export async function callVisitor(request, eventId) {
  const sb = adminClient();
  const gate = await eventGate(request, eventId);
  if (!sb || !gate.found) return { found: false };
  const event = await eventById(sb, eventId);
  if (!event) return { found: false };
  const staff = gate.via === "staff";
  const call = callOf(event);
  if (!staff && (gate.draft || (!call.open && !call.closesOn))) return { found: false };
  return { sb, found: true, staff, event, call, entered: gate.open, open: callIsOpen(call, todayAt(event)) };
}

// Date and place stay with the event's page: an author who couldn't open it learns them when their talk is accepted.
async function authorFacts(sb, paper, event) {
  if (!event) return null;
  const facts = { when: eventWhen(event), where: eventWhere(event) };
  if (paper.status === "Accepted") return facts;
  const { data: gate, error } = await sb.rpc("event_page_gate", { p_event: event.id, p_user: null, p_emails: [String(paper.config?.email || "").trim().toLowerCase()].filter(Boolean), p_invite: null });
  if (error) console.error("[conference.paper.gate]", error.message);
  return gate?.via ? facts : null;
}

async function mailAuthor(sb, paper, event, { subject, body, label, request, notification, key }) {
  const link = await ensureLink(sb, { projectId: paper.project_id, kind: "paper", subjectId: paper.id, event, email: paper.config.email });
  const organizer = await organizerName(sb, paper.project_id, event);
  const facts = await authorFacts(sb, paper, event);
  const result = await sendConferenceEmail({
    projectId: paper.project_id, notification, to: paper.config.email, organizer, key,
    mail: { subject, name: paper.config.authorName, body: body + (facts ? eventFacts(event) : ""), cta: { url: `${guestBaseUrl(request)}${linkPath(link)}`, label }, footer: "This page is yours alone, so please don't forward the link." },
  });
  if (result.ok && !result.skipped) await markSent(sb, link);
  return result;
}

// Saves a proposal from the public form and emails its author a link to follow it.
export async function submitPaper(visitor, values, request) {
  const { sb, event } = visitor;
  const same = await records(sb, event.project_id, "paper", (q) => q.eq("config->>eventId", event.id).eq("config->>email", values.email));
  if (same.some((r) => r.name.toLowerCase() === values.title.toLowerCase() && r.status !== "Withdrawn")) return { error: "You've already sent this talk. The link to it is in your email." };
  const { title, ...config } = values;
  const [paper] = await rows(sb.from("conference_records").insert({ project_id: event.project_id, module: "paper", name: title, status: "Submitted", config: { ...config, eventId: event.id, submittedAt: new Date().toISOString(), viaForm: true } }).select("id,project_id,name,status,config"), "paper");
  const result = await mailAuthor(sb, paper, event, { subject: `We have your talk for ${event.name}`, body: p(`Thank you for sending “${title}”. We'll email you when there's a decision.`), label: "See your proposal", request, notification: "cfp_submission_received", key: `cfp-${paper.id}` })
    .catch((error) => {
      console.error("[conference.paper.mail]", error);
      return { ok: false };
    });
  return { sent: Boolean(result.ok && !result.skipped) };
}

export async function paperPage(sb, link) {
  const paper = await recordById(sb, link.subject_id, "paper");
  if (!paper) return null;
  const event = await eventById(sb, paper.config?.eventId);
  const c = paper.config || {};
  const call = callOf(event);
  const files = await listFiles(sb, paper.id);
  return {
    paper, event, organizer: await organizerName(sb, paper.project_id, event),
    view: {
      title: paper.name, abstract: c.abstract || "", authorName: c.authorName || "", company: c.company || "", bio: c.bio || "", track: c.track || "", format: c.format || "Talk", links: Array.isArray(c.links) ? c.links : [],
      email: c.email || "", status: authorStatus(paper), message: c.decision ? c.decisionNote || "" : "", canEdit: Boolean(event) && canEditPaper(paper, call, todayAt(event)), tracks: call.tracks || [], closesOn: call.closesOn || "",
      files: files.map(publicFile), event: event ? { name: event.name, ...(await authorFacts(sb, paper, event)) } : null,
    },
  };
}

// The author's address stays the one the link was sent to.
export async function editPaper(sb, paper, values) {
  const { title, ...change } = values;
  delete change.email;
  return savePortal(sb, paper.id, "paper", { ...change, editedAt: new Date().toISOString() }, { name: title });
}
export const withdrawPaper = (sb, paper) => savePortal(sb, paper.id, "paper", { withdrawnAt: new Date().toISOString() }, { status: "Withdrawn" });

const SAY = {
  Accepted: (paper, event) => ({ subject: `Your talk for ${event.name} is in`, body: p(`We'd love to have “${paper.name}” at ${event.name}.`) }),
  Waitlisted: (paper, event) => ({ subject: `Your talk for ${event.name} is on the waiting list`, body: p(`We liked “${paper.name}”, and it's on our waiting list for ${event.name}. We'll write again if a place opens up.`) }),
  Rejected: (paper, event) => ({ subject: `Your talk for ${event.name}`, body: p(`Thank you for sending “${paper.name}”. We couldn't fit it into ${event.name} this time.`) }),
};

// Turns an accepted proposal into a draft session with its speaker, once. Both stay as they are when they already exist.
async function onAgenda(sb, paper, event) {
  const c = paper.config || {};
  const email = String(c.email || "").trim().toLowerCase();
  let speakerId = c.speakerId;
  if (!speakerId || !(await recordById(sb, speakerId, "speaker"))) {
    const known = email ? (await records(sb, paper.project_id, "speaker")).find((s) => String(s.config?.email || "").trim().toLowerCase() === email) : null;
    speakerId = known?.id || (await rows(sb.from("conference_records").insert({ project_id: paper.project_id, module: "speaker", name: c.authorName || email || "Speaker", status: "Invited", config: { email, company: c.company || "", bio: c.bio || "", topics: Array.isArray(c.topics) ? c.topics : [], eventId: event.id } }).select("id"), "speaker"))[0].id;
  }
  let sessionId = c.sessionId;
  if (!sessionId || !(await recordById(sb, sessionId, "session"))) {
    sessionId = (await rows(sb.from("conference_records").insert({ project_id: paper.project_id, module: "session", name: paper.name, status: "Draft", config: { eventId: event.id, track: c.track || "", description: c.abstract || "", speaker: c.authorName || "", speakerIds: [speakerId], paperId: paper.id, signup: "open" } }).select("id"), "session"))[0].id;
  }
  return { speakerId, sessionId };
}

// Records the team's decision, puts an accepted talk on the agenda as a draft, and tells the author.
export async function decidePaper(sb, paper, { decision, note = "", request }) {
  if (!DECISIONS[decision]) return { error: "Choose accept, waiting list or reject." };
  if (paper.status === "Withdrawn") return { error: "The author withdrew this proposal." };
  const event = await eventById(sb, paper.config?.eventId);
  if (!event || event.project_id !== paper.project_id) return { error: "Choose which event this proposal is for first, and save." };
  const made = decision === "Accepted" ? await onAgenda(sb, paper, event) : {};
  const text = String(note || "").trim().slice(0, 2000);
  const again = paper.config?.decision === decision && (paper.config?.decisionNote || "") === text;
  const saved = await mergeConfig(sb, paper.id, "paper", (c) => ({ ...made, decision, decisionNote: text, decidedAt: new Date().toISOString(), portalKeys: [...new Set([...(c.portalKeys || []), "decision", "decisionNote", "decidedAt", "speakerId", "sessionId", "@status"])], portalRev: (Number(c.portalRev) || 0) + 1 }), { status: decision });
  const answer = { record: { status: saved.status, config: saved.config } };
  if (!paper.config?.email) return { ...answer, emailed: false, why: "There's no email address on this proposal, so tell the author yourself." };
  const say = SAY[decision](paper, event);
  const result = await mailAuthor(sb, saved, event, { subject: say.subject, body: say.body + (text ? p(text) : ""), label: "See your proposal", request, notification: "cfp_decision", key: again ? undefined : `cfp-${paper.id}-${decision}-${saved.config.portalRev}` });
  if (result.skipped) return { ...answer, emailed: false, why: "This email is switched off under Settings, Notifications." };
  return result.ok ? { ...answer, emailed: true } : { ...answer, emailed: false, why: "The decision is saved, but the email couldn't be sent. Try again." };
}

export async function emailPaper(sb, paper, { request }) {
  if (!paper.config?.email) return { error: "Add the author's email address first." };
  const event = await eventById(sb, paper.config.eventId);
  const result = await mailAuthor(sb, paper, event, { subject: `Your talk${event ? ` for ${event.name}` : ""}`, body: p(`Here is the link to “${paper.name}”.`), label: "See your proposal", request, notification: "cfp_submission_received" });
  if (result.skipped) return { error: "This email is switched off under Settings, Notifications. Copy the link and send it yourself." };
  return result.ok ? { sent: true } : { error: "The email couldn't be sent. Copy the link and send it yourself, or try again." };
}
