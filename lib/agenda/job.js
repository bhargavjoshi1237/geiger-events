import { resolveAudienceEmails } from "@/lib/audience/resolve";
import { isEveryone } from "@/lib/community/channels";
import { eventById, rows } from "@/lib/conference/db";
import { organizerName, sendConferenceEmail } from "@/lib/conference/mail";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { dateToWall, safeZone } from "@/lib/meetings/time";
import { mapLimit } from "@/lib/sourcing/server";
import { adminClient } from "@/lib/supabase/admin";
import { selectAll } from "@/lib/supabase/select_all";

import { placesEmail, reminderEmail } from "./email.js";
import { dayLabelFor } from "./sessions.js";
import { agendaPageOf, agendaView } from "./view.js";
import { sessionsOf } from "./server.js";

const AT_ONCE = 5;
const DAY = 86_400_000;
const groupBy = (list, key) => {
  const map = new Map();
  for (const item of list) map.set(key(item), [...(map.get(key(item)) || []), item]);
  return [...map.values()];
};

// An event with its sessions as guests see them, cancelled ones included so their news can be written.
async function loadEvents(sb, eventIds) {
  const entries = await mapLimit([...new Set(eventIds)], AT_ONCE, async (id) => {
    const event = await eventById(sb, id);
    if (!event) return [id, null];
    const sessions = await rows(selectAll(() => sb.from("conference_records").select("id,name,status,config").eq("project_id", event.project_id).eq("module", "session").eq("config->>eventId", id).order("id")), "sessions");
    const view = agendaView({ event, sessions: sessions.map((s) => ({ ...s, status: "Scheduled" })), speakers: [] });
    return [id, { event, organizer: await organizerName(sb, event.project_id, event), sessions: new Map(view.map((s) => [s.id, s])) }];
  });
  return new Map(entries);
}

// Emails people about their places: confirmed, moved up from the waiting list, changed, called off or assigned.
async function sendNotices(sb, baseUrl, until) {
  let sent = 0;
  while (Date.now() < until) {
    const claimed = await rows(sb.rpc("claim_session_notices", { p_limit: 100 }), "claim");
    if (!claimed.length) break;
    const events = await loadEvents(sb, claimed.map((c) => c.event_id));
    await mapLimit(groupBy(claimed, (c) => `${c.event_id}:${c.email}`), AT_ONCE, async (group) => {
      const found = events.get(group[0].event_id);
      const items = group.map((g) => ({ session: found?.sessions.get(g.session_id), notice: g.notice, status: g.status })).filter((i) => i.session);
      const over = found?.event?.status === "Ended";
      let done = !items.length || over;
      if (!done) {
        const { event, organizer } = found;
        const result = await sendConferenceEmail({
          projectId: event.project_id, notification: "session_change", to: group[0].email, organizer,
          key: `places:${group.map((g) => `${g.id}.${g.notice}.${new Date(g.notice_at).getTime()}`).sort().join(",")}`.slice(0, 200),
          mail: placesEmail({ event, name: group[0].name, items, url: `${baseUrl}/e/${event.id}/agenda` }),
        });
        done = result.ok || result.skipped;
        if (result.ok) sent += 1;
      }
      // Cleared only while it is still the same news; something newer waits for the next run.
      if (done) for (const g of group) await rows(sb.from("session_places").update({ notice: null, notice_at: null, notice_lease: null }).eq("id", g.id).eq("notice", g.notice).eq("notice_at", g.notice_at), "clear");
    });
    if (claimed.length < 100) break;
  }
  return sent;
}

// Which day's schedule is due now: tomorrow's from 09:00 the day before, today's until it starts. Pure.
export function reminderDays(now, zone) {
  const wall = dateToWall(now, safeZone(zone));
  if (!wall) return [];
  const tomorrow = new Date(Date.parse(`${wall.date}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
  return wall.minutes >= 9 * 60 ? [wall.date, tomorrow] : [wall.date];
}

// One email per person per day with the sessions they chose. Marked before sending, so nobody is reminded twice.
async function sendReminders(sb, baseUrl, now, until) {
  const from = new Date(now.getTime() - DAY).toISOString().slice(0, 10);
  const to = new Date(now.getTime() + 2 * DAY).toISOString().slice(0, 10);
  const near = await rows(selectAll(() => sb.from("conference_records").select("id,config").eq("module", "session").in("status", ["Scheduled", "Live"]).is("deleted_at", null).gte("config->>date", from).lte("config->>date", to).order("id")), "near sessions");
  let sent = 0;
  for (const [eventId, sessions] of new Map(groupBy(near.filter((s) => s.config?.eventId), (s) => s.config.eventId).map((g) => [g[0].config.eventId, g]))) {
    if (Date.now() > until) break;
    const event = await eventById(sb, eventId);
    if (!event || ["Draft", "Cancelled", "Ended"].includes(event.status)) continue;
    const page = agendaPageOf(event);
    if (!page.published || page.remind === false) continue;
    const view = new Map(agendaView({ event, sessions: (await sessionsOf(sb, event)), speakers: [] }).map((s) => [s.id, s]));
    const organizer = await organizerName(sb, event.project_id, event);
    for (const day of reminderDays(now, event.timezone)) {
      const ids = sessions.filter((s) => s.config.date === day && view.get(s.id)?.startsAt > now.toISOString()).map((s) => s.id);
      if (!ids.length) continue;
      const due = await rows(sb.from("session_places").update({ reminded_on: day }).in("session_id", ids).eq("status", "going").or(`reminded_on.is.null,reminded_on.neq.${day}`).select("session_id,email,name"), "mark reminded");
      await mapLimit(groupBy(due, (d) => d.email), AT_ONCE, async (group) => {
        const items = group.map((g) => ({ session: view.get(g.session_id) })).filter((i) => i.session).sort((a, b) => a.session.startsAt.localeCompare(b.session.startsAt));
        const result = await sendConferenceEmail({
          projectId: event.project_id, notification: "session_reminder", to: group[0].email, organizer, key: `agenda-day:${event.id}:${day}:${group[0].email}:${items.length}`,
          mail: reminderEmail({ event, name: group[0].name, items, day: dayLabelFor(day), url: `${baseUrl}/e/${event.id}/agenda` }),
        });
        if (result.ok) sent += 1;
        // A refused send may try again on the next run; one that may have arrived does not.
        else if (!result.skipped && !result.uncertain) await rows(sb.from("session_places").update({ reminded_on: null }).in("session_id", items.map((i) => i.session.id)).eq("email", group[0].email).eq("reminded_on", day), "retry reminder");
      });
    }
  }
  return sent;
}

export async function runAgenda({ request = null, now = new Date(), budgetMs = 30_000 } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const until = Date.now() + budgetMs;
  const baseUrl = guestBaseUrl(request);
  return { ok: true, notices: await sendNotices(sb, baseUrl, until), reminders: await sendReminders(sb, baseUrl, now, until) };
}

// Puts assigned agendas on the schedules of the people they are for. Changed ones every run, all published ones once an hour, for guests who joined since.
export async function runAssignments({ now = new Date() } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  await rows(sb.from("conference_records").update({ status: "Published" }).eq("module", "agenda_assignment").eq("status", "Scheduled").lte("starts_at", now.toISOString()).is("deleted_at", null).select("id"), "publish");
  const COLUMNS = "id,project_id,status,config,deleted_at,updated_at";
  const recent = new Date(now.getTime() - 15 * 60_000).toISOString();
  const all = now.getUTCMinutes() < 5;
  const due = await rows(sb.from("conference_records").select(COLUMNS).eq("module", "agenda_assignment").or(all ? `status.eq.Published,updated_at.gte.${new Date(now.getTime() - 2 * DAY).toISOString()}` : `updated_at.gte.${recent}`).order("updated_at", { ascending: false }).limit(500), "assignments");
  const counts = { ok: true, added: 0, removed: 0, released: all ? await rows(sb.rpc("release_lost_places"), "release") : 0, errors: 0 };
  for (const row of due) {
    try {
      const live = row.status === "Published" && !row.deleted_at;
      const everyone = isEveryone(row.config?.audience);
      const { emails } = live ? await resolveAudienceEmails(row.project_id, row.config?.audience, { client: sb }) : { emails: [] };
      const result = await rows(sb.rpc("sync_assigned_agenda", { p_assignment: row.id, p_people: emails.map((email) => ({ email })), p_tell: row.config?.notify === true, p_only_going: everyone }), "assign");
      counts.added += result.added || 0;
      counts.removed += result.removed || 0;
    } catch (error) {
      console.error("[agenda.assign]", row.id, error);
      counts.errors += 1;
    }
  }
  return counts;
}
