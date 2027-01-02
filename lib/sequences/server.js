import { eventStart } from "@/lib/push/server/time";
import { listGuests } from "@/lib/supabase/contacts";
import { ApiError } from "@/lib/staff_access/errors";

import { loadOptouts, resolveAudience } from "../campaigns/audience.js";
import { isText } from "../campaigns/check.js";
import { SENDING_OFF, SENDING_ON } from "../campaigns/sending.js";
import { textingState } from "../campaigns/server.js";
import { loadSenders } from "../messaging/context.js";
import { cleanEmail, cleanPhone, countPicked, guestsOfEvent, pickRecipients, reasonLabel } from "../messaging/people.js";
import { sequenceProblems } from "./check.js";
import { firstStep, isDateBased, stepNow } from "./timing.js";

const HOUR = 3_600_000;
const CHUNK = 500;
const lower = (v) => String(v || "").trim().toLowerCase();

async function rows(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

// The same person joins a sequence once per event, however many ways they arrive.
const enrolmentKey = (sequence, eventId, person) => `${sequence.id}:${eventId || "none"}:${cleanEmail(person.email) || cleanPhone(person.phone) || person.contactId || ""}`;

export async function enrol(sb, sequence, people, { event = null, source = "manual", sourceId = null, now = new Date() } = {}) {
  if (!SENDING_ON) return 0;
  const eventId = event?.id || null;
  const first = firstStep(sequence.config, { now, eventStart: event ? eventStart(event).start : null });
  if (!first) return 0;
  const entries = people
    .filter((p) => cleanEmail(p.email) || cleanPhone(p.phone) || p.contactId)
    .map((p) => ({
      project_id: sequence.project_id, sequence_id: sequence.id, event_id: eventId, source, source_id: sourceId, contact_id: p.contactId || null,
      name: p.name || "", email: lower(p.email), phone: p.phone || "", step_index: first.index, next_run_at: first.at.toISOString(), dedupe_key: enrolmentKey(sequence, eventId, p),
    }));
  const unique = [...new Map(entries.map((e) => [e.dedupe_key, e])).values()];
  let added = 0;
  for (let i = 0; i < unique.length; i += CHUNK) {
    const saved = await rows(sb.from("sequence_enrolments").upsert(unique.slice(i, i + CHUNK), { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id"), "enrol");
    added += saved?.length || 0;
  }
  return added;
}

const TRIGGER_OF = { "registration.submitted": "registration", "ticket.purchased": "registration", "rsvp.confirmed": "rsvp" };

// Puts the person behind one outbox event into every sequence that waits for it.
export async function enrolFromEvent(sb, item, event, { now = new Date() } = {}) {
  const trigger = TRIGGER_OF[item.type];
  if (!SENDING_ON || !trigger || item.workflow_id || !event) return 0;
  const sequences = await rows(sb.from("campaign_assets").select("*").eq("project_id", item.project_id).eq("module", "sequence").eq("active", true).not("activated_at", "is", null).is("deleted_at", null), "sequences");
  let added = 0;
  for (const sequence of sequences || []) {
    const config = sequence.config || {};
    if ((config.trigger || "registration") !== trigger || (config.eventId && config.eventId !== event.id)) continue;
    const bought = item.type === "ticket.purchased";
    added += await enrol(sb, sequence, [{ name: item.data.name, email: item.data.email, phone: item.data.phone }], { event, now, source: bought ? "order" : trigger, sourceId: bought ? item.data.orderId : item.data.registrationId });
  }
  return added;
}

// Date sequences: everyone who is going joins, also those who sign up later.
export async function planDateSequences(sb, { now = new Date() } = {}) {
  if (!SENDING_ON) return 0;
  const sequences = await rows(sb.from("campaign_assets").select("*").eq("module", "sequence").eq("active", true).not("activated_at", "is", null).is("deleted_at", null).eq("config->>trigger", "date").limit(500), "sequences");
  const guestLists = new Map();
  let added = 0;
  for (const sequence of sequences || []) {
    try {
      if (!sequence.config?.eventId) continue;
      const event = await rows(sb.from("events").select("*").eq("id", sequence.config.eventId).eq("project_id", sequence.project_id).is("deleted_at", null).maybeSingle(), "event");
      if (!event || ["Cancelled", "Draft"].includes(event.status)) continue;
      if (!firstStep(sequence.config, { now, eventStart: eventStart(event).start })) continue;
      if (!guestLists.has(sequence.project_id)) guestLists.set(sequence.project_id, await listGuests(sequence.project_id, { client: sb }));
      const guests = guestLists.get(sequence.project_id);
      if (guests) added += await enrol(sb, sequence, guestsOfEvent(guests, event.id), { event, source: "date", now });
    } catch (e) {
      console.error("[sequences.plan]", sequence.id, e);
    }
  }
  return added;
}

// Someone whose booking was cancelled leaves the sequence it started.
async function leftReason(sb, enrolment, event) {
  if (enrolment.event_id && (!event || event.deleted_at || event.status === "Cancelled")) return "The event was cancelled.";
  if (enrolment.source === "order" && enrolment.source_id) {
    const order = await rows(sb.from("event_orders").select("status,cancelled_at").eq("id", enrolment.source_id).maybeSingle(), "order");
    if (!order || order.cancelled_at || ["cancelled", "refunded"].includes(order.status)) return "Their order was cancelled or refunded.";
  }
  if (["registration", "rsvp"].includes(enrolment.source) && enrolment.source_id) {
    const reg = await rows(sb.from("registrations").select("status,deleted_at").eq("id", enrolment.source_id).maybeSingle(), "registration");
    if (!reg || reg.deleted_at || ["Cancelled", "Declined"].includes(reg.status)) return "Their registration was cancelled.";
  }
  return "";
}

async function contactOf(sb, enrolment) {
  const query = sb.from("contacts").select("*").eq("project_id", enrolment.project_id).is("deleted_at", null);
  const found = await rows(enrolment.contact_id ? query.eq("id", enrolment.contact_id) : query.ilike("email", enrolment.email.replace(/[%_\\]/g, "\\$&")), "contact");
  return (found || []).map((c) => ({ id: c.id, name: c.name, email: c.email, phone: c.phone, tags: c.tags, blocked: c.blocked, consentEmail: c.consent_email, consentSms: c.consent_sms }));
}

async function advanceOne(sb, enrolment, shared, now) {
  const save = (patch) => rows(sb.from("sequence_enrolments").update({ attempts: 0, ...patch, lease_until: null, updated_at: new Date().toISOString() }).eq("id", enrolment.id).eq("status", "active"), "enrolment");
  const stop = (status, reason = null) => save({ status, reason, finished_at: now.toISOString() });

  const sequence = await shared.sequence(enrolment.sequence_id);
  if (!sequence) return stop("stopped", "The sequence was deleted.");
  const event = enrolment.event_id ? await shared.event(enrolment.event_id, enrolment.project_id) : null;
  const left = await leftReason(sb, enrolment, event);
  if (left) return stop("stopped", left);

  const { problems, sender } = await shared.state(sequence);
  if (problems.length) return save({ next_run_at: new Date(now.getTime() + HOUR).toISOString(), reason: `On hold: ${problems[0]}` });

  const turn = stepNow(sequence.config, enrolment.step_index, { now, eventStart: event ? eventStart(event).start : null });
  if (turn.done) return stop("done");
  if (turn.wait) return save({ next_run_at: turn.wait.toISOString(), reason: null });
  if (turn.send) {
    const channel = turn.send.channel || "email";
    const contacts = await contactOf(sb, enrolment);
    const person = { contactId: contacts[0]?.id || enrolment.contact_id, name: enrolment.name || contacts[0]?.name || "", email: enrolment.email, phone: enrolment.phone || contacts.find((c) => c.phone)?.phone || "", tags: contacts[0]?.tags || [], blocked: contacts.some((c) => c.blocked), consentEmail: contacts.some((c) => c.consentEmail), consentSms: contacts.some((c) => c.consentSms) };
    const [picked] = pickRecipients([person], { channel, consentOnly: enrolment.source === "manual" && sequence.config.consentOnly !== false, optouts: await shared.optouts(enrolment.project_id, channel), countryCode: sender?.countryCode });
    const { id: stepId, ...content } = turn.send;
    await rows(sb.from("message_sends").upsert({
      project_id: enrolment.project_id, event_id: enrolment.event_id, source: "sequence", source_id: sequence.id, step: String(stepId || enrolment.step_index), channel,
      contact_id: person.contactId || null, name: person.name, address: picked.address, content,
      dedupe_key: `sequence:${enrolment.id}:${stepId || enrolment.step_index}`, status: picked.skip ? "skipped" : "queued", reason: picked.skip || null, send_after: now.toISOString(),
    }, { onConflict: "dedupe_key", ignoreDuplicates: true }), "queue");
    // Someone who opted out of one channel can still get the other steps; a blocked person gets nothing more.
    if (picked.skip === "blocked") return stop("stopped", reasonLabel("blocked"));
  }
  return turn.next ? save({ step_index: turn.next.index, next_run_at: turn.next.at.toISOString(), reason: null }) : stop("done");
}

// Reads each sequence, event and setting once per batch.
function sharedReads(sb) {
  const cache = new Map();
  const once = (key, load) => {
    if (!cache.has(key)) cache.set(key, load());
    return cache.get(key);
  };
  return {
    sequence: (id) => once(`s:${id}`, () => rows(sb.from("campaign_assets").select("*").eq("id", id).is("deleted_at", null).maybeSingle(), "sequence")),
    event: (id, projectId) => once(`e:${id}`, () => rows(sb.from("events").select("*").eq("id", id).eq("project_id", projectId).maybeSingle(), "event")),
    optouts: (projectId, channel) => once(`o:${projectId}:${channel}`, () => loadOptouts(sb, projectId, channel)),
    state: (sequence) => once(`p:${sequence.id}`, async () => {
      const sender = (await loadSenders(sb, [sequence.project_id])).get(sequence.project_id);
      const texting = (sequence.config?.steps || []).some((s) => isText(s.channel)) ? await textingState(sb, sequence.project_id) : null;
      return { sender, problems: sequenceProblems(sequence.config, { sender, texting }) };
    }),
  };
}

export async function advanceEnrolments(sb, { now = new Date(), budgetMs = 20_000 } = {}) {
  if (!SENDING_ON) return 0;
  const until = Date.now() + budgetMs;
  let done = 0;
  while (Date.now() < until) {
    const claimed = await rows(sb.rpc("claim_enrolments", { p_limit: 50 }), "claim");
    if (!claimed?.length) break;
    const shared = sharedReads(sb);
    for (const enrolment of claimed) {
      try {
        await advanceOne(sb, enrolment, shared, now);
        done += 1;
      } catch (e) {
        console.error("[sequences.advance]", enrolment.id, e);
        // The lease runs out and it is tried again; after ten tries it stops rather than looping forever.
        if (enrolment.attempts >= 10) await sb.from("sequence_enrolments").update({ status: "stopped", reason: "Something went wrong and it couldn't go on.", finished_at: now.toISOString(), lease_until: null }).eq("id", enrolment.id);
      }
    }
    if (claimed.length < 50) break;
  }
  return done;
}

// Adding people by hand. `audience` has the same shape as a campaign's.
export async function enrolAudience(sb, sequence, { audience, segmentId, eventId, preview = false }) {
  if (!preview && !SENDING_ON) throw new ApiError("invalid_state", 409, SENDING_OFF);
  const config = sequence.config || {};
  if (isDateBased(config)) throw new ApiError("invalid_state", 409, "People join this one by themselves when they sign up for its event.");
  const event = config.eventId || eventId ? await rows(sb.from("events").select("*").eq("id", config.eventId || eventId).eq("project_id", sequence.project_id).is("deleted_at", null).maybeSingle(), "event") : null;
  const senders = await loadSenders(sb, [sequence.project_id]);
  const channel = config.steps?.[0]?.channel || "email";
  const picked = await resolveAudience(sb, { projectId: sequence.project_id, channel, type: "sequence", audience, segmentId, eventId }, { countryCode: senders.get(sequence.project_id)?.countryCode });
  const counts = countPicked(picked);
  const reasons = Object.entries(counts.reasons).sort((a, b) => b[1] - a[1]).map(([key, people]) => ({ key, label: reasonLabel(key), people }));
  if (preview) return { ...counts, reasons };
  if (!sequence.active || !sequence.activated_at) throw new ApiError("invalid_state", 409, "Switch the sequence on first.");
  const added = await enrol(sb, sequence, picked.filter((p) => !p.skip).map((p) => p.person), { event, source: "manual" });
  return { added, already: counts.willGet - added };
}

