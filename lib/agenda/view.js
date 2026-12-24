// What a visitor may see of an agenda. Pure: only the fields named here ever leave the server.

import { DATE_RE, safeZone, wallToDate } from "../meetings/time.js";
import { dayLabelFor, minutesToLabel, placesLeft, sessionCapacity, sessionDuration, sessionStart, speakerIdsOf } from "./sessions.js";

export const PUBLIC_STATUSES = ["Scheduled", "Live"];
export const DEFAULT_AGENDA_PAGE = { published: false, onEventPage: false, buttonLabel: "", showPlaces: true, remind: true };
export const agendaPageOf = (event) => ({ ...DEFAULT_AGENDA_PAGE, ...(event?.metadata?.agendaPage && typeof event.metadata.agendaPage === "object" ? event.metadata.agendaPage : {}) });

const text = (v) => String(v ?? "").trim();
const link = (v) => {
  const raw = text(v);
  if (!raw || /^\s*(javascript|data|vbscript|file):/i.test(raw)) return "";
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
};
const handle = (v) => {
  const raw = text(v).replace(/^@/, "").replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "").split(/[/?#]/)[0];
  return raw ? `https://x.com/${encodeURIComponent(raw)}` : "";
};

// A speaker's public card. Their email, phone, files and notes stay with the team.
export function speakerCard(row) {
  const c = row?.config || {};
  return {
    id: row.id, name: text(row.name), title: text(c.title), company: text(c.company), bio: text(c.bio), photo: text(row.cover_url ?? row.coverUrl),
    links: [["Website", link(c.website)], ["LinkedIn", link(c.linkedin)], ["X", handle(c.twitter)]].filter(([, href]) => href).map(([label, href]) => ({ label, href })),
  };
}
export const isPublicSpeaker = (row) => Boolean(row) && row.status !== "Declined";

// When a session starts and ends, or nulls when its day isn't known. `only` is the event's date, used when the agenda never names a second day.
export function sessionInstants(config, zone, only = "") {
  const date = DATE_RE.test(text(config?.date)) ? config.date : only;
  const start = sessionStart({ config });
  if (!DATE_RE.test(date) || start == null) return { startsAt: null, endsAt: null };
  const tz = safeZone(zone);
  return { startsAt: wallToDate(date, start, tz).toISOString(), endsAt: wallToDate(date, start + sessionDuration({ config }), tz).toISOString() };
}

export function soleDate(event, sessions) {
  const days = new Set((sessions || []).map((s) => text(s.config?.date) || text(s.config?.day)).filter(Boolean));
  return days.size <= 1 ? text(event?.event_date).slice(0, 10) : "";
}

// The sessions as the page shows them, in order. `figures` is a Map of session id to { going, waiting }; `mine` maps session id to this person's status.
export function agendaView({ event, sessions, speakers, figures = new Map(), mine = new Map(), showPlaces = true }) {
  const people = new Map((speakers || []).filter(isPublicSpeaker).map((s) => [s.id, s]));
  const listed = (sessions || []).filter((s) => PUBLIC_STATUSES.includes(s.status) && !s.deleted_at);
  const only = soleDate(event, listed);
  return listed
    .map((s) => {
      const c = s.config || {};
      const start = sessionStart(s);
      const left = placesLeft(c, figures.get(s.id)?.going);
      const cards = speakerIdsOf(s).map((id) => people.get(id)).filter(Boolean).map(speakerCard);
      return {
        id: s.id, title: text(s.name), live: s.status === "Live", date: text(c.date) || only, day: text(c.day) || dayLabelFor(only) || "", ...sessionInstants(c, event?.timezone, only),
        start: start == null ? "" : minutesToLabel(start), end: start == null || !text(c.endTime) ? "" : minutesToLabel(start + sessionDuration(s)),
        track: text(c.track), room: text(c.room), description: text(c.description), speakers: cards, speakerText: cards.length || speakerIdsOf(s).length ? "" : text(c.speaker),
        limited: sessionCapacity(c) != null, left: showPlaces ? left : null, full: left === 0, waitlist: c.waitlist !== false, mine: mine.get(s.id) || null,
      };
    })
    .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || a.day.localeCompare(b.day, undefined, { numeric: true }) || (a.startsAt || "9").localeCompare(b.startsAt || "9") || (a.start ? 0 : 1) - (b.start ? 0 : 1) || a.track.localeCompare(b.track) || a.title.localeCompare(b.title));
}

// Sessions on someone's own list that happen at the same time as this one.
export function overlapsMine(session, view) {
  if (!session?.startsAt) return [];
  return view.filter((s) => s.id !== session.id && (s.mine === "going") && s.startsAt && s.startsAt < session.endsAt && session.startsAt < s.endsAt);
}
