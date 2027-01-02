import { agendaView } from "@/lib/agenda/view";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";

import { eventById, recordById, records, savePortal } from "./db.js";
import { listFiles, publicFile } from "./files.js";
import { ensureLink, linkPath, markSent } from "./links.js";
import { eventFacts, organizerName, p, sendConferenceEmail } from "./mail.js";
import { speakerTasks } from "./speaker.js";

// The sessions a speaker is on, whichever event they belong to.
export async function sessionsFor(sb, speaker) {
  return records(sb, speaker.project_id, "session", (q) => q.contains("config", { speakerIds: [speaker.id] }).neq("status", "Cancelled"));
}

// The event an invitation is about: the one with the speaker's first session, or the one whose line-up they're on.
export async function eventFor(sb, speaker, sessions) {
  const id = speaker.config?.eventId || sessions.find((s) => s.config?.eventId)?.config.eventId;
  if (id) return eventById(sb, id);
  const { data } = await sb.from("events").select("*").eq("project_id", speaker.project_id).is("deleted_at", null).contains("metadata", { speakerIds: [speaker.id] }).order("event_date").limit(1).maybeSingle();
  return data || null;
}

// Everything on a speaker's own page, and nothing about anyone else.
export async function speakerPage(sb, link) {
  const speaker = await recordById(sb, link.subject_id, "speaker");
  if (!speaker) return null;
  const [files, sessions, rooms] = await Promise.all([listFiles(sb, speaker.id), sessionsFor(sb, speaker), records(sb, speaker.project_id, "backstage", (q) => q.contains("config", { speakerIds: [speaker.id] }).neq("status", "Wrapped"))]);
  const main = await eventFor(sb, speaker, sessions);
  const events = [];
  for (const id of [...new Set([main?.id, ...sessions.map((s) => s.config?.eventId)].filter(Boolean))]) {
    const event = id === main?.id ? main : await eventById(sb, id);
    if (!event || event.project_id !== speaker.project_id) continue;
    const mine = sessions.filter((s) => s.config?.eventId === id);
    // A draft session is shown as such: the speaker should know it isn't settled.
    const view = agendaView({ event, sessions: mine.map((s) => ({ ...s, status: "Scheduled" })), speakers: [] });
    events.push({
      id, name: event.name || "Event", when: eventWhen(event), where: eventWhere(event), timezone: event.timezone || "",
      sessions: view.map((s) => ({ id: s.id, title: s.title, day: s.day, start: s.start, end: s.end, room: s.room, track: s.track, description: s.description, draft: mine.find((m) => m.id === s.id)?.status === "Draft" })),
      backstage: rooms.filter((r) => !r.config?.eventId || r.config.eventId === id).map((r) => ({ id: r.id, name: r.name, session: r.config.sessionTitle || "", callTime: r.config.callTime || "", contact: r.config.stageManager || "", joinUrl: /^https?:\/\//i.test(r.config.joinUrl || "") ? r.config.joinUrl : "", runOfShow: r.config.runOfShow || "" })),
    });
  }
  const c = speaker.config || {};
  return {
    speaker, organizer: await organizerName(sb, speaker.project_id, main), events,
    view: {
      name: speaker.name, status: speaker.status, photo: speaker.cover_url || "", deadline: c.deadline || "", note: c.portalNote || "",
      title: c.title || "", company: c.company || "", phone: c.phone || "", bio: c.bio || "", twitter: c.twitter || "", linkedin: c.linkedin || "", website: c.website || "",
      topics: Array.isArray(c.topics) ? c.topics : [], avNeeds: c.avNeeds || "", avNone: c.avNone === true, availability: c.availability || "", anyTime: c.anyTime === true,
      files: files.map(publicFile), tasks: speakerTasks(speaker, files),
    },
  };
}

export const saveSpeaker = (sb, id, change, extra) => savePortal(sb, id, "speaker", { ...change, lastReplyAt: new Date().toISOString() }, extra);

const MAIL = {
  invite: ({ event, name, organizer, deadline }) => ({
    subject: event ? `Speaking at ${event.name}` : `${organizer} would like you to speak`,
    body: p(event ? `${organizer} would like you to speak at ${event.name}.` : `${organizer} would like you to speak at an upcoming event.`) + (event ? eventFacts(event) : "")
      + p(`Use your own page to say yes or no, and to send your bio, photo, slides and what you need on stage.${deadline ? ` Please do it by ${deadline}.` : ""}`),
    label: "Open your speaker page", name,
  }),
  remind: ({ event, name, organizer, deadline, missing }) => ({
    subject: event ? `Still needed for ${event.name}` : "A few things are still missing",
    body: p(`${organizer} is still waiting for: ${missing.join(", ")}.${deadline ? ` The deadline is ${deadline}.` : ""}`),
    label: "Open your speaker page", name,
  }),
};

// Emails a speaker their page. `kind` is "invite" or "remind".
export async function emailSpeaker(sb, speaker, { kind = "invite", userId, request, renew = false }) {
  const email = String(speaker.config?.email || "").trim().toLowerCase();
  if (!email) return { error: "Add the speaker's email address first." };
  const sessions = await sessionsFor(sb, speaker);
  const event = await eventFor(sb, speaker, sessions);
  const missing = speakerTasks(speaker, await listFiles(sb, speaker.id)).filter((t) => !t.done).map((t) => t.label.toLowerCase());
  if (kind === "remind" && !missing.length) return { error: "They've already sent everything." };
  const link = await ensureLink(sb, { projectId: speaker.project_id, kind: "speaker", subjectId: speaker.id, event, email, userId, renew });
  const organizer = await organizerName(sb, speaker.project_id, event);
  const mail = MAIL[kind]({ event, name: speaker.name, organizer, deadline: speaker.config?.deadline || "", missing });
  const result = await sendConferenceEmail({
    projectId: speaker.project_id, notification: "speaker_invite", to: email, organizer,
    mail: { ...mail, cta: { url: `${guestBaseUrl(request)}${linkPath(link)}`, label: mail.label }, footer: "This page is yours alone, so please don't forward the link." },
  });
  if (result.skipped) return { error: "This email is switched off under Settings, Notifications. Copy the link and send it yourself." };
  if (!result.ok) return { error: "The email couldn't be sent. Copy the link and send it yourself, or try again." };
  await markSent(sb, link);
  return { sent: true };
}

// Tells the person who invited a speaker that they answered.
export async function tellTeam(sb, link, subject, text, { url }) {
  const { data } = link.created_by ? await sb.auth.admin.getUserById(link.created_by) : { data: null };
  const to = data?.user?.email;
  if (!to) return;
  await sendConferenceEmail({ projectId: link.project_id, notification: "organizer_alert", to, organizer: "Geiger Events", mail: { subject, body: p(text), cta: { url, label: "Open in Geiger Events" }, footer: "You're receiving this because you sent the link." } });
}
