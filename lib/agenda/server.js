import { records, eventById, rows } from "@/lib/conference/db";
import { eventGate } from "@/lib/events/page_access/server";
import { adminClient } from "@/lib/supabase/admin";

import { PUBLIC_STATUSES, agendaPageOf, agendaView } from "./view.js";
import { speakerIdsOf } from "./sessions.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const sessionsOf = (sb, event) => records(sb, event.project_id, "session", (q) => q.eq("config->>eventId", event.id));

export async function speakersOf(sb, projectId, sessions) {
  const ids = [...new Set((sessions || []).flatMap(speakerIdsOf))].filter((id) => UUID.test(id));
  return ids.length ? records(sb, projectId, "speaker", (q) => q.in("id", ids)) : [];
}

export async function holdsPlace(sb, eventId, email) {
  const { data, error } = await sb.rpc("holds_place_at", { p_event: eventId, p_email: email });
  if (error) throw new Error(`holds_place_at: ${error.message}`);
  return data === true;
}

// Who is asking for this agenda: { found, open, staff, event, page, emails, email, guest }. `guest` means a ticket or registration for the event.
export async function agendaVisitor(request, eventId) {
  const sb = adminClient();
  const gate = await eventGate(request, eventId);
  if (!sb || !gate.found) return { found: false };
  const event = await eventById(sb, eventId);
  if (!event) return { found: false };
  const staff = gate.via === "staff";
  const page = agendaPageOf(event);
  if (!staff && (gate.draft || !page.published)) return { found: false };
  const emails = gate.visitor.emails;
  let email = "";
  if (gate.open) for (const e of emails) if (await holdsPlace(sb, event.id, e)) { email = e; break; }
  return { sb, found: true, open: gate.open, staff, event, page, emails, email: email || emails[emails.length - 1] || "", guest: Boolean(email), name: gate.visitor.name };
}

// The agenda with this person's own list marked on it.
export async function loadAgenda(visitor) {
  const { sb, event, page, emails } = visitor;
  const [sessions, figures, mine] = await Promise.all([
    sessionsOf(sb, event),
    rows(sb.rpc("session_figures", { p_event: event.id }), "figures"),
    emails.length ? rows(sb.from("session_places").select("session_id,status").eq("event_id", event.id).in("email", emails).neq("status", "cancelled"), "places") : [],
  ]);
  const speakers = await speakersOf(sb, event.project_id, sessions.filter((s) => PUBLIC_STATUSES.includes(s.status)));
  return agendaView({
    event, sessions, speakers, showPlaces: page.showPlaces !== false,
    figures: new Map(figures.map((f) => [f.session_id, { going: Number(f.going), waiting: Number(f.waiting) }])),
    mine: new Map(mine.map((m) => [m.session_id, m.status])),
  });
}

const REFUSED = {
  closed: "This session isn't taking sign-ups any more.",
  full: "This session is full.",
  email: "Sign in first, so we know whose schedule this is.",
};

// Adds a session to someone's schedule or takes it off. Returns { status } or { error, code }.
export async function changePlace(visitor, sessionId, action) {
  const { sb, event, email, guest, emails } = visitor;
  if (!UUID.test(String(sessionId || ""))) return { error: "That session isn't on this agenda.", code: 404 };
  if (!emails.length) return { error: REFUSED.email, code: 401 };
  const session = (await records(sb, event.project_id, "session", (q) => q.eq("id", sessionId).eq("config->>eventId", event.id)))[0];
  if (!session) return { error: "That session isn't on this agenda.", code: 404 };
  if (action === "leave") {
    for (const address of emails) await rows(sb.rpc("leave_session_place", { p_session: session.id, p_email: address }), "leave");
    return { status: null };
  }
  if (!guest) return { error: "Your own schedule is for people with a ticket or a registration. If you booked with another address, sign in with that one.", code: 403 };
  const result = await rows(sb.rpc("take_session_place", { p_session: session.id, p_email: email, p_name: visitor.name || "" }), "take");
  if (result.error) return { error: REFUSED[result.error] || REFUSED.closed, code: 409 };
  return { status: result.status };
}
