import { buildContext, normalizeSpec, resolvePeople } from "@/lib/audience/resolve";
import { loadOptouts } from "@/lib/campaigns/audience";
import { loadSenders } from "@/lib/messaging/context";
import { UUID } from "@/lib/messaging/guard";
import { personFromGuest, pickRecipients } from "@/lib/messaging/people";
import { releaseScheduledAnnouncements } from "@/lib/push/server/plan";
import { adminClient } from "@/lib/supabase/admin";
import { listGuests } from "@/lib/supabase/contacts";
import { listOrders } from "@/lib/supabase/orders";
import { listSegments } from "@/lib/supabase/segments";

import { channelsOf, isEveryone } from "./channels.js";
import { isOpen, questionsOf, summarise } from "./questions.js";

const LATE_MS = 48 * 3_600_000;
const CHUNK = 500;

async function rows(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

const viewOf = (row) => ({ id: row.id, projectId: row.project_id, module: row.module, name: row.name || "", status: row.status, endsAt: row.ends_at, config: row.config || {} });

// The people an audience setting picks, with what is needed to write to them.
async function peopleOf(sb, projectId, audience) {
  const spec = normalizeSpec(audience);
  const eventId = spec.scope === "event" ? spec.eventId : "";
  const [guests, segments, orders] = await Promise.all([listGuests(projectId, { client: sb }), listSegments(projectId, { client: sb }), eventId ? listOrders(eventId, { client: sb }) : []]);
  // A failed read must never look like nobody.
  if (!guests || !orders || !segments) throw new Error("Couldn't load the audience.");
  const byEmail = new Map(guests.map((g) => [String(g.email || "").toLowerCase(), g]));
  const { pool, ctx } = buildContext({ guests, orders, eventId });
  return resolvePeople(spec, pool, { segments, ctx }).map((p) => {
    const guest = byEmail.get(p.email);
    return guest ? personFromGuest(guest) : { contactId: null, name: p.name || "", email: p.email, phone: "", tags: [], blocked: false, consentEmail: false, consentSms: false };
  });
}

// Puts an announcement's emails and texts in the message queue. Its key per address means a second run adds nobody twice.
async function queueAnnouncement(sb, row, people) {
  const channels = channelsOf(row.config);
  const sender = (await loadSenders(sb, [row.project_id])).get(row.project_id);
  const audience = normalizeSpec(row.config?.audience);
  let queued = 0;
  for (const channel of channels) {
    const picked = pickRecipients(people, { channel, consentOnly: false, optouts: await loadOptouts(sb, row.project_id, channel), countryCode: sender?.countryCode });
    const body = String(row.config?.body || "").trim();
    const content = channel === "email" ? { subject: row.name, body, blocks: [], greeting: true } : { body: [row.name, body].filter(Boolean).join("\n") };
    const list = picked.map(({ person, address, skip }, i) => ({
      project_id: row.project_id, event_id: UUID.test(audience.eventId) ? audience.eventId : null, source: "announcement", source_id: row.id, channel, contact_id: person.contactId, name: person.name, address, content,
      dedupe_key: `announcement:${row.id}:${channel}:${address || `none:${person.contactId || person.email || i}`}`, status: skip ? "skipped" : "queued", reason: skip || null,
    }));
    for (let i = 0; i < list.length; i += CHUNK) await rows(sb.from("message_sends").upsert(list.slice(i, i + CHUNK), { onConflict: "dedupe_key", ignoreDuplicates: true }), "queue");
    queued += list.length;
  }
  return queued;
}

// Every minute: release scheduled announcements, send what was just announced, and keep the lists of open polls and surveys fresh.
export async function runCommunity({ now = new Date(), budgetMs = 30_000 } = {}) {
  const sb = adminClient();
  if (!sb) return { ok: false, error: "The service role key isn't set." };
  const until = Date.now() + budgetMs;
  const counts = { released: await releaseScheduledAnnouncements(sb, now), closed: 0, lists: 0, queued: 0 };
  counts.closed = (await rows(sb.from("community_records").update({ status: "Closed" }).in("module", ["poll", "survey"]).in("status", ["Live", "Open"]).lte("ends_at", now.toISOString()).is("deleted_at", null).select("id"), "close"))?.length || 0;
  while (Date.now() < until) {
    const claimed = await rows(sb.rpc("claim_community", { p_limit: 10 }), "claim");
    if (!claimed?.length) break;
    for (const row of claimed) {
      try {
        const everyone = isEveryone(row.config?.audience);
        const announce = row.module === "announcement" && row.sent_at && now - new Date(row.sent_at) < LATE_MS && channelsOf(row.config).length;
        const people = !everyone || announce ? await peopleOf(sb, row.project_id, row.config?.audience) : [];
        await rows(sb.rpc("set_community_people", { p_record: row.id, p_emails: everyone ? [] : people.map((p) => p.email).filter(Boolean) }), "people");
        if (announce) counts.queued += await queueAnnouncement(sb, row, people);
        // An announcement's list is fixed the moment it goes out.
        await rows(sb.from("community_records").update({ people_at: new Date().toISOString(), lease_until: null }).eq("id", row.id), "done");
        counts.lists += 1;
      } catch (e) {
        // The lease runs out by itself and the next run tries again.
        console.error("[community.people]", row.id, e);
      }
    }
    if (claimed.length < 10) break;
  }
  return { ok: true, ...counts };
}

// The polls, surveys and announcements in these projects that are meant for this person.
export async function forMember(sb, projectIds, email, { modules, statuses, limit = 50 }) {
  if (!projectIds.length) return [];
  const found = await rows(sb.from("community_records").select("id,project_id,module,name,status,config,ends_at,sent_at,created_at,updated_at").in("module", modules).in("status", statuses).in("project_id", projectIds).is("deleted_at", null).order("updated_at", { ascending: false }).limit(limit * 4), "community");
  const targeted = found.filter((r) => !isEveryone(r.config?.audience)).map((r) => r.id);
  const mine = targeted.length ? new Set((await rows(sb.from("community_people").select("record_id").eq("email", email.trim().toLowerCase()).in("record_id", targeted), "people")).map((r) => r.record_id)) : new Set();
  return found.filter((r) => mine.has(r.id) || isEveryone(r.config?.audience)).slice(0, limit);
}

// The poll or survey behind a public link: { sb, record, organizer }, or null.
export async function loadPublic(id) {
  const sb = adminClient();
  if (!sb || !UUID.test(String(id || ""))) return null;
  const { data, error } = await sb.from("community_records").select("*").eq("id", id).in("module", ["poll", "survey"]).neq("status", "Draft").is("deleted_at", null).maybeSingle();
  if (error) console.error("[community.public]", error.message);
  if (!data) return null;
  const senders = await loadSenders(sb, [data.project_id]);
  return { sb, record: viewOf(data), organizer: senders.get(data.project_id)?.name || "" };
}

// Anyone with the link may answer unless it's kept to the people it was made for; then the guest portal has to say who they are.
export async function mayAnswer(sb, record, member) {
  if (record.config.membersOnly !== true) return true;
  if (!member) return false;
  const email = member.email.trim().toLowerCase();
  if (!isEveryone(record.config.audience)) {
    const { data, error } = await sb.from("community_people").select("email").eq("record_id", record.id).eq("email", email).maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return true;
  }
  // The stored list can be ten minutes old, so someone who just registered is looked up.
  return (await peopleOf(sb, record.projectId, record.config.audience)).some((p) => p.email.trim().toLowerCase() === email);
}

export async function publicResults(sb, record) {
  const questions = questionsOf(record);
  const [tally, { count, error }] = await Promise.all([
    rows(sb.rpc("community_tally", { p_record: record.id }), "tally"),
    sb.from("community_responses").select("id", { count: "exact", head: true }).eq("record_id", record.id),
  ]);
  if (error) throw new Error(error.message);
  return { responses: count || 0, questions: summarise(questions, tally, count || 0).filter((q) => q.bars).map(({ id, text, bars }) => ({ id, text, bars: bars.filter((b) => !b.removed) })) };
}

export async function saveAnswers(sb, record, { key, answers, name, email }) {
  if (!isOpen(record)) return { error: "This isn't taking answers any more.", status: 409 };
  await rows(sb.from("community_responses").upsert({ project_id: record.projectId, record_id: record.id, respondent_key: key, name: name || null, email: email || null, answers, updated_at: new Date().toISOString() }, { onConflict: "record_id,respondent_key" }), "answer");
  return { ok: true };
}
