import { sendNotificationEmail } from "@/lib/email/notifications";
import { sendOutcome, STALE_MS } from "@/lib/guest_emails/rules";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { loadSenders } from "@/lib/messaging/context";
import { notifyProjectTeam, notifyRegistrationPending } from "@/lib/notifications/server";
import { adminClient } from "@/lib/supabase/admin";

import { approvalEmail, guestMessageEmail, itemName, lowStockEmail, teamReplyEmail } from "./copy.js";

const BATCH = 20;
const AT_ONCE = 4;
// The bell rings once per request; past this many at a time the email says how many there are.
const MAX_BELLS = 20;

async function read(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

const one = (sb, table, columns, id, label) => read(sb.from(table).select(columns).eq("id", id).maybeSingle(), label);

// Each gives { skip } or { to, notification, mail }. Ringing the bell again on a second try changes nothing.
const KINDS = {
  async approval(sb, notice, baseUrl) {
    const event = await one(sb, "events", "id,name,project_id,deleted_at,status", notice.event_id, "event");
    if (!event || event.deleted_at || event.status === "Cancelled") return { skip: "event gone" };
    const waiting = await read(
      sb.from("registrations").select("id,name,email,source").eq("event_id", event.id).eq("status", "Pending").is("deleted_at", null)
        .gte("created_at", notice.ref?.since || notice.created_at).order("created_at").limit(500),
      "requests",
    );
    const people = waiting.filter((r) => r.source !== "Import");
    if (!people.length) return { skip: "already decided" };
    for (const r of people.slice(0, MAX_BELLS)) {
      await notifyRegistrationPending({ event: { id: event.id, name: event.name, projectId: event.project_id }, registrationId: r.id, name: r.name || r.email });
    }
    return {
      notification: "registration_request",
      mail: approvalEmail({ eventName: event.name || "your event", people, url: `${baseUrl}/project/${event.project_id}/approvalgates` }),
    };
  },

  async guest_message(sb, notice, baseUrl) {
    const [thread, message] = await Promise.all([
      one(sb, "portal_threads", "id,project_id,event_id,subject,member_name,member_email,organiser_unread", notice.subject_id, "conversation"),
      one(sb, "portal_thread_messages", "id,body", notice.ref?.messageId, "message"),
    ]);
    if (!thread || !message) return { skip: "message gone" };
    const event = thread.event_id ? await one(sb, "events", "name", thread.event_id, "event") : null;
    const guest = { name: thread.member_name, email: thread.member_email, subject: thread.subject || "Support request", eventName: event?.name || "" };
    await notifyProjectTeam(thread.project_id, "portal.message", { ...guest, messageId: message.id });
    return { notification: "guest_message", mail: guestMessageEmail({ ...guest, text: message.body, url: `${baseUrl}/project/${thread.project_id}/messages` }) };
  },

  async team_reply(sb, notice, baseUrl) {
    const thread = await one(sb, "portal_threads", "id,project_id,event_id,subject,member_name,member_email,member_unread", notice.subject_id, "conversation");
    if (!thread?.member_email) return { skip: "conversation gone" };
    if (!thread.member_unread) return { skip: "already read" };
    const [[last], event, senders] = await Promise.all([
      read(sb.from("portal_thread_messages").select("body").eq("thread_id", thread.id).eq("sender", "organiser").order("created_at", { ascending: false }).limit(1), "answer"),
      thread.event_id ? one(sb, "events", "organizer", thread.event_id, "event") : null,
      loadSenders(sb, [thread.project_id]),
    ]);
    if (!last) return { skip: "message gone" };
    return {
      to: [thread.member_email],
      notification: "portal_support_reply",
      mail: teamReplyEmail({
        name: thread.member_name, organizer: event?.organizer || senders.get(thread.project_id)?.name || "", subject: thread.subject || "your message",
        text: last.body, url: `${baseUrl}/members?tab=messages&thread=${thread.id}`,
      }),
    };
  },

  async low_stock(sb, notice, baseUrl) {
    const item = await one(sb, "inventory_items", "id,project_id,parent_id,name,variant_label,on_hand,reorder_point,active,deleted_at", notice.subject_id, "item");
    if (!item || item.deleted_at || !item.active) return { skip: "item gone" };
    const onHand = Number(item.on_hand);
    const reorderAt = Number(item.reorder_point);
    if (!(reorderAt > 0) || onHand > reorderAt) return { skip: "restocked" };
    const parent = item.parent_id ? await one(sb, "inventory_items", "name", item.parent_id, "item") : null;
    const name = itemName(item, parent);
    await notifyProjectTeam(item.project_id, "inventory.low", { item: name, onHand, reorderAt, noticeId: notice.id });
    return { notification: "low_stock", mail: lowStockEmail({ item: name, onHand, reorderAt, url: `${baseUrl}/project/${item.project_id}/items` }) };
  },
};

async function deliver(sb, notice, baseUrl) {
  // A timer that was off for days shouldn't ring for last week's news.
  if (Date.now() - new Date(notice.send_after).getTime() > STALE_MS) return { status: "skipped", last_error: "too late" };
  const built = await KINDS[notice.kind](sb, notice, baseUrl);
  if (built.skip) return { status: "skipped", last_error: built.skip };
  const to = built.to || (await read(sb.rpc("notice_people", { p_project: notice.project_id, p_event: notice.event_id }), "team"));
  if (!to.length) return { status: "skipped", last_error: "nobody to write to" };
  const results = [];
  for (const address of to) {
    // The key keeps a second try from reaching anyone twice.
    results.push(await sendNotificationEmail({
      projectId: notice.project_id, notification: built.notification, template: `events.${built.notification}`, to: address, ...built.mail, idempotencyKey: `notice:${notice.id}:${address}`,
    }));
  }
  const failed = results.find((r) => !r.ok && !r.skipped);
  return sendOutcome(failed || results.find((r) => r.ok) || results[0], notice.attempts);
}

async function handle(sb, notice, baseUrl) {
  let outcome;
  try {
    outcome = await deliver(sb, notice, baseUrl);
  } catch (error) {
    console.error("[notices.send]", notice.kind, error);
    outcome = sendOutcome({ ok: false, error: error?.message }, notice.attempts);
  }
  delete outcome.provider_id;
  const { error } = await sb.from("notices").update({ ...outcome, lease_until: null, updated_at: new Date().toISOString() }).eq("id", notice.id);
  if (error) console.error("[notices.record]", error.message);
  return outcome.status;
}

// Tells the team, or the guest, about everything that's due. Two runs at once are fine: each row is claimed by one of them.
export async function runNotices({ request = null, budgetMs = 40_000 } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const baseUrl = guestBaseUrl(request);
  const counts = { sent: 0, skipped: 0, queued: 0, failed: 0 };
  const until = Date.now() + budgetMs;
  while (Date.now() < until) {
    const notices = await read(sb.rpc("claim_notices", { p_limit: BATCH }), "queue");
    const queue = [...notices];
    const work = async () => {
      for (let notice = queue.shift(); notice; notice = queue.shift()) counts[await handle(sb, notice, baseUrl)] += 1;
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    if (notices.length < BATCH) break;
  }
  return { ok: true, ...counts };
}
