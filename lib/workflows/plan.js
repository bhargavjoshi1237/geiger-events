import { eventStart } from "@/lib/push/server/time";
import { listGuests } from "@/lib/supabase/contacts";
import { selectAll } from "@/lib/supabase/select_all";

import { guestsOfEvent } from "../messaging/people.js";
import { timedHours } from "./check.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

async function rows(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

// Whether a clock-based workflow is due for an event right now. Pure.
export function timedVerdict(trigger, hours, start, now = new Date()) {
  if (!start) return false;
  const gap = now.getTime() - start.getTime();
  if (trigger === "event.starting_soon") return gap < 0 && -gap <= hours * HOUR;
  // Within two days, so switching it on doesn't reach back to old events.
  return gap >= hours * HOUR && gap <= hours * HOUR + 2 * DAY;
}

// Clock-based triggers: notes an outbox event per guest once their event's time comes.
export async function planTimedWorkflows(sb, { now = new Date() } = {}) {
  const workflows = await rows(sb.from("workflows").select("*").eq("status", "Active").in("trigger", ["event.starting_soon", "attendee.no_show"]).not("activated_at", "is", null).is("deleted_at", null).limit(500), "workflows");
  const guestLists = new Map();
  let noted = 0;
  for (const workflow of workflows || []) {
    try {
      const hours = timedHours(workflow.trigger, (workflow.steps || []).find((s) => s.kind === "trigger")?.config);
      const soon = workflow.trigger === "event.starting_soon";
      const day = (ms) => new Date(now.getTime() + ms).toISOString().slice(0, 10);
      let query = sb.from("events").select("*").eq("project_id", workflow.project_id).is("deleted_at", null)
        .gte("event_date", soon ? day(-DAY) : day(-hours * HOUR - 4 * DAY)).lte("event_date", soon ? day(hours * HOUR + DAY) : day(DAY)).limit(200);
      if (workflow.scope === "event") query = query.eq("id", workflow.event_id);
      const due = (await rows(query, "events")).filter((e) => !["Draft", "Cancelled"].includes(e.status) && timedVerdict(workflow.trigger, hours, eventStart(e).start, now));
      for (const event of due) {
        if (!soon) {
          // Without a single check-in the door list wasn't used, and everyone would look absent.
          const { count, error } = await sb.from("checkin_attendance").select("id", { count: "exact", head: true }).eq("event_id", event.id).eq("status", "in").is("deleted_at", null);
          if (error) throw new Error(error.message);
          if (!count) continue;
        }
        if (!guestLists.has(workflow.project_id)) guestLists.set(workflow.project_id, await listGuests(workflow.project_id, { client: sb }));
        const guests = guestLists.get(workflow.project_id);
        if (!guests) continue;
        let people = guestsOfEvent(guests, event.id, soon ? "going" : "not_arrived");
        if (!soon) people = await notScanned(sb, event.id, people);
        const items = people.filter((p) => p.email).map((p) => ({
          project_id: workflow.project_id, type: workflow.trigger, event_id: event.id, workflow_id: workflow.id, data: { name: p.name, email: p.email.toLowerCase(), phone: p.phone },
          dedupe_key: `${workflow.trigger}:${workflow.id}:${event.id}:${event.event_date}:${p.email.toLowerCase()}`,
        }));
        for (let i = 0; i < items.length; i += 500) noted += (await rows(sb.from("automation_events").upsert(items.slice(i, i + 500), { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id"), "note"))?.length || 0;
      }
    } catch (e) {
      console.error("[workflows.plan]", workflow.id, e);
    }
  }
  return noted;
}

// A scan at the door doesn't always change the registration, so the scans have the last word.
async function notScanned(sb, eventId, people) {
  const all = async (build) => {
    const { data, error } = await selectAll(build);
    if (error) throw new Error(error.message);
    return data;
  };
  const [scans, registrations, orders] = await Promise.all([
    all(() => sb.from("checkin_attendance").select("id,registration_id,order_id").eq("event_id", eventId).eq("status", "in").is("deleted_at", null).order("id")),
    all(() => sb.from("registrations").select("id,email").eq("event_id", eventId).order("id")),
    all(() => sb.from("event_orders").select("id,buyer_email").eq("event_id", eventId).order("id")),
  ]);
  const emailOf = new Map([...registrations.map((r) => [r.id, r.email]), ...orders.map((o) => [o.id, o.buyer_email])]);
  const here = new Set(scans.flatMap((s) => [emailOf.get(s.registration_id), emailOf.get(s.order_id)]).filter(Boolean).map((e) => e.trim().toLowerCase()));
  return people.filter((p) => !here.has(p.email.trim().toLowerCase()));
}
