import { resolveAudienceEmails } from "@/lib/audience/resolve";
import { ticketWindow } from "@/lib/events/ticket_rules";
import { eventStart } from "@/lib/push/server/time";
import { adminClient } from "@/lib/supabase/admin";
import { selectAll } from "@/lib/supabase/select_all";

import { alertEmail, dueAlerts, parseEmails } from "./alerts.js";
import { notInstalled } from "./rules.js";
import { guestBaseUrl, runGuestEmails } from "./runner.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Reminders go out a day ahead. A scheduler that was off for a while still catches up until three hours before.
const REMIND_MS = DAY;
const LAST_CALL_MS = 3 * HOUR;
const EVENT_COLUMNS = "id,project_id,name,status,type,organizer,event_date,event_time,timezone,venue,address,city,capacity,sold,revenue,created_by,metadata";
const TEAM_ROLES = ["Owner", "Admin", "Co-host"];
const START_KEY = "guest_emails:start";

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

async function read(query, label) {
  const { data, error, count } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return count ?? data ?? [];
}

// Events near enough for a reminder or an alert, including ones that finished in the last month for "after it ends".
async function liveEvents(sb, now) {
  return read(
    selectAll(() =>
      sb
        .from("events")
        .select(EVENT_COLUMNS)
        .or(`event_date.gte.${isoDay(now.getTime() - 30 * DAY)},event_date.is.null`)
        .not("status", "in", "(Draft,Cancelled)")
        .is("deleted_at", null)
        .order("id"),
    ),
    "events",
  );
}

export function reminderDue(event, now = new Date()) {
  if (event.status === "Ended") return null;
  const { start } = eventStart(event);
  if (!start) return null;
  const left = start.getTime() - now.getTime();
  return left <= REMIND_MS && left > LAST_CALL_MS ? new Date(start.getTime() - REMIND_MS) : null;
}

async function alertFacts(sb, event, now) {
  const active = () => sb.from("registrations").select("id", { count: "exact", head: true }).eq("event_id", event.id).is("deleted_at", null);
  const typeIds = (Array.isArray(event.metadata?.tickets) ? event.metadata.tickets : []).map((t) => t?.ticketTypeId).filter(Boolean);
  const [registrations, waitlisted, newRegistrations, lastOrder, types] = await Promise.all([
    read(active().in("status", ["Confirmed", "Checked-in"]), "registrations"),
    read(active().eq("status", "Waitlisted"), "waitlist"),
    read(sb.from("registrations").select("id,name,email,created_at").eq("event_id", event.id).is("deleted_at", null).neq("source", "Import").gte("created_at", new Date(now.getTime() - DAY).toISOString()).limit(1000), "new registrations"),
    read(sb.from("event_orders").select("created_at").eq("event_id", event.id).is("cancelled_at", null).order("created_at", { ascending: false }).limit(1), "last order"),
    typeIds.length ? read(sb.from("ticketing_records").select("config").in("id", typeIds).is("deleted_at", null), "ticket types") : [],
  ]);
  const capacity = Number(event.capacity) || 0;
  const sold = Number(event.sold) || 0;
  return {
    capacity,
    sold,
    remaining: capacity > 0 ? Math.max(0, capacity + Math.max(0, Number(event.metadata?.capacityBuffer) || 0) - sold) : null,
    revenue: Number(event.revenue) || 0,
    registrations: Number(registrations) || 0,
    waitlisted: Number(waitlisted) || 0,
    newRegistrations: Array.isArray(newRegistrations) ? newRegistrations : [],
    lastOrderAt: lastOrder[0]?.created_at || null,
    opensAt: types.map((t) => ticketWindow(t.config, event.timezone).opensAt).filter((d) => d && d > now),
  };
}

// The event's hosts and admins who accepted their invite, and whoever created it.
async function teamEmails(sb, event) {
  const [team, creator] = await Promise.all([
    read(sb.from("event_team_members").select("email").eq("event_id", event.id).eq("status", "active").in("role", TEAM_ROLES).is("deleted_at", null), "team"),
    event.created_by ? sb.auth.admin.getUserById(event.created_by) : null,
  ]);
  return [...team.map((m) => m.email), creator?.data?.user?.email].filter(Boolean);
}

async function queueAlert(sb, event, due, baseUrl) {
  const { alert, key, line } = due;
  const staff = new Set(parseEmails([...(alert.notifyTeam ? await teamEmails(sb, event) : []), alert.extraEmails].filter(Boolean).join(",")));
  const guests = alert.audience ? (await resolveAudienceEmails(event.project_id, alert.audience, { client: sb })).emails.map((e) => e.toLowerCase()).filter((e) => !staff.has(e)) : [];
  const messages = [
    { list: [...staff], mail: alertEmail({ event, line, url: `${baseUrl}/project/${event.project_id}` }) },
    { list: guests, mail: alertEmail({ event, line, url: `${baseUrl}/e/${event.id}`, guest: true }) },
  ];
  let queued = 0;
  for (const { list, mail } of messages) {
    for (const to of list) {
      const { error } = await sb.rpc("queue_guest_email", {
        p_project_id: event.project_id, p_event_id: event.id, p_kind: "organizer_alert", p_to: to, p_key: `${key}:${to}`, p_ref: mail,
      });
      if (error) console.error("[guest_emails.alert]", error.message);
      else queued += 1;
    }
  }
  return queued;
}

// When these emails were first planned. What was already due by then is history: it's noted, not sent.
async function startOf(sb) {
  const found = async () => sb.from("guest_emails").select("created_at,ref").eq("dedupe_key", START_KEY).maybeSingle();
  const { data, error } = await found();
  if (error) throw error;
  // Without the mark the first run was cut off, so this one finishes it.
  if (data) return { at: new Date(data.created_at), first: data.ref?.done !== true };
  const { error: saveError } = await sb.from("guest_emails").upsert({ kind: "start", to_email: "", dedupe_key: START_KEY, status: "skipped" }, { onConflict: "dedupe_key", ignoreDuplicates: true });
  if (saveError) throw saveError;
  const { data: saved, error: readError } = await found();
  if (readError || !saved) throw readError || new Error("The start wasn't saved.");
  return { at: new Date(saved.created_at), first: true };
}

// Marks an alert that was true before the start as told.
async function noteAlert(sb, event, key) {
  const { error } = await sb.from("guest_emails").upsert(
    { project_id: event.project_id, event_id: event.id, kind: "organizer_alert", to_email: "", dedupe_key: `${key}:start`, status: "skipped", last_error: "already true when alerts were switched on" },
    { onConflict: "dedupe_key", ignoreDuplicates: true },
  );
  if (error) throw new Error(error.message);
}

// Queues the reminders and alerts that have come due, then sends. Keys make a second run of the same minute harmless.
export async function planGuestEmails({ request = null, now = new Date() } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const baseUrl = guestBaseUrl(request);
  let events;
  let start;
  try {
    start = await startOf(sb);
    events = await liveEvents(sb, now);
  } catch (error) {
    if (notInstalled(error)) return { ok: true, off: true };
    console.error("[guest_emails.plan]", error);
    return { ok: false, error: "Couldn't read the events." };
  }
  const counts = { reminders: 0, alerts: 0, errors: 0 };
  // An alert that has gone out stays quiet, whoever is added to it later.
  const alreadySent = async (key) =>
    (await read(sb.from("guest_emails").select("id").eq("kind", "organizer_alert").like("dedupe_key", `${key.replace(/[\\%_]/g, "\\$&")}:%`).limit(1), "sent alerts")).length > 0;
  for (const event of events) {
    try {
      const due = reminderDue(event, now);
      if (due && due >= start.at) counts.reminders += Number(await read(sb.rpc("queue_event_reminders", { p_event_id: event.id, p_due: due.toISOString() }), "reminders")) || 0;
      if (Array.isArray(event.metadata?.alerts) && event.metadata.alerts.some((a) => a?.enabled !== false)) {
        for (const alert of dueAlerts(event, await alertFacts(sb, event, now), now)) {
          if (await alreadySent(alert.key)) continue;
          if (start.first) await noteAlert(sb, event, alert.key);
          else counts.alerts += await queueAlert(sb, event, alert, baseUrl);
        }
      }
    } catch (error) {
      counts.errors += 1;
      console.error("[guest_emails.plan]", event.id, error);
    }
  }
  // An event that couldn't be read gets another try, but not for ever.
  if (start.first && (!counts.errors || now - start.at > HOUR)) await read(sb.from("guest_emails").update({ ref: { done: true } }).eq("dedupe_key", START_KEY), "start");
  return { ...counts, ...(await runGuestEmails({ request, budgetMs: 25_000 })) };
}
