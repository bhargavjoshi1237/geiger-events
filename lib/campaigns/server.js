import { sendSuiteEmail } from "@/lib/email/client";
import { guestBaseUrl } from "@/lib/guest_emails/runner";
import { eventStart } from "@/lib/push/server/time";
import { ApiError } from "@/lib/staff_access/errors";

import { composeMessage } from "../messaging/compose.js";
import { loadContext, loadSenders } from "../messaging/context.js";
import { fromHeader } from "../messaging/links.js";
import { countPicked, reasonLabel } from "../messaging/people.js";
import { abVariant, scheduleTime, scheduleVerdict } from "../messaging/rules.js";

import { resolveAudience } from "./audience.js";
import { campaignProblems, isText } from "./check.js";
import { mayRun, SENDING_OFF, SENDING_ON } from "./sending.js";

const CHUNK = 500;
const LEASE_MS = 3 * 60_000;
const bag = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

export const campaignModel = (row) => ({
  id: row.id, projectId: row.project_id, name: row.name, channel: row.channel || "email", type: row.type || "newsletter", status: row.status || "draft",
  segmentId: row.segment_id, eventId: row.event_id, content: bag(row.content), ab: bag(row.ab), audience: bag(row.audience), schedule: bag(row.schedule),
});

function must({ data, error }, label) {
  if (error) {
    console.error(`[campaigns.${label}]`, error.message);
    throw new ApiError("store_error", 500, "Couldn't save the campaign. Try again.");
  }
  return data;
}

// Moves a campaign on only while it's still in one of the expected states, so two clicks or two servers can't both do it.
async function move(sb, id, from, patch) {
  return must(await sb.from("campaigns").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).is("deleted_at", null).in("status", from).select("*").maybeSingle(), "move");
}

export async function textingState(sb, projectId) {
  const { data, error } = await sb.from("connections").select("status,info").eq("project_id", projectId).eq("kind", "twilio").maybeSingle();
  if (error) throw new Error(error.message);
  return { connected: Boolean(data), ...(data?.info || {}) };
}

async function problemsOf(sb, campaign) {
  const [senders, texting] = await Promise.all([loadSenders(sb, [campaign.projectId]), isText(campaign.channel) ? textingState(sb, campaign.projectId) : null]);
  return { sender: senders.get(campaign.projectId), problems: campaignProblems(campaign, { sender: senders.get(campaign.projectId), texting }) };
}

async function loadEvent(sb, campaign) {
  if (!campaign.eventId) return null;
  return must(await sb.from("events").select("*").eq("id", campaign.eventId).eq("project_id", campaign.projectId).maybeSingle(), "event");
}

export async function previewAudience(sb, campaign) {
  const senders = await loadSenders(sb, [campaign.projectId]);
  const picked = await resolveAudience(sb, campaign, { countryCode: senders.get(campaign.projectId)?.countryCode });
  const counts = countPicked(picked);
  return {
    ...counts,
    reasons: Object.entries(counts.reasons).sort((a, b) => b[1] - a[1]).map(([key, people]) => ({ key, label: reasonLabel(key), people })),
    sample: picked.filter((p) => !p.skip).slice(0, 8).map((p) => ({ name: p.person.name, address: p.address })),
  };
}

// Writes one row per person. Run again after a crash, it only adds the people who are still missing.
export async function expandCampaign(sb, row) {
  if (!SENDING_ON) return null;
  const now = new Date();
  const { data: leased, error } = await sb.from("campaigns")
    .update({ lease_until: new Date(now.getTime() + LEASE_MS).toISOString() })
    .eq("id", row.id).eq("status", "sending").is("expanded_at", null).is("deleted_at", null)
    .or(`lease_until.is.null,lease_until.lt.${now.toISOString()}`)
    .select("*").maybeSingle();
  if (error) throw new Error(error.message);
  if (!leased) return null;
  const campaign = campaignModel(leased);
  const senders = await loadSenders(sb, [campaign.projectId]);
  const picked = await resolveAudience(sb, campaign, { countryCode: senders.get(campaign.projectId)?.countryCode });
  if (!picked.some((p) => !p.skip)) {
    const counts = countPicked(picked);
    const why = Object.entries(counts.reasons).sort((a, b) => b[1] - a[1])[0];
    await sb.from("campaigns").update({ status: "paused", lease_until: null, error: counts.total ? `Nobody could be sent this. Most common reason: ${reasonLabel(why[0]).toLowerCase()}.` : "Nobody was on the list when this was due." }).eq("id", campaign.id).eq("status", "sending");
    return { people: 0 };
  }
  const rows = picked.map(({ person, address, skip }, i) => ({
    project_id: campaign.projectId,
    event_id: campaign.eventId || (campaign.audience.source === "event" ? campaign.audience.eventId : null) || null,
    source: "campaign",
    source_id: campaign.id,
    variant: campaign.ab.enabled && !skip && campaign.channel !== "push" ? abVariant(campaign.id, address, campaign.ab.split) : "",
    channel: campaign.channel,
    contact_id: person.contactId,
    name: person.name,
    address,
    dedupe_key: `campaign:${campaign.id}:${address || `none:${person.contactId || person.email || person.name || i}`}`,
    status: skip ? "skipped" : "queued",
    reason: skip || null,
  }));
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error: insertError } = await sb.from("message_sends").upsert(rows.slice(i, i + CHUNK), { onConflict: "dedupe_key", ignoreDuplicates: true });
    if (insertError) throw new Error(insertError.message);
  }
  must(await sb.from("campaigns").update({ expanded_at: new Date().toISOString(), lease_until: null, error: null }).eq("id", campaign.id), "expanded");
  return { people: rows.length };
}

// Every minute: start what is due, write out new lists, close what is finished.
export async function advanceCampaigns(sb, { now = new Date(), budgetMs = 40_000 } = {}) {
  if (!SENDING_ON) return { ok: true, off: true };
  const until = Date.now() + budgetMs;
  const counts = { started: 0, held: 0, listed: 0, finished: 0 };
  const { data: scheduled, error } = await sb.from("campaigns").select("*").eq("status", "scheduled").is("deleted_at", null)
    .or(`scheduled_at.lte.${now.toISOString()},schedule->>mode.in.(before_event,after_event)`).order("scheduled_at").limit(500);
  if (error) return { ok: false, error: error.message };
  const eventIds = [...new Set((scheduled || []).map((c) => c.event_id).filter(Boolean))];
  const { data: events, error: eventsError } = eventIds.length ? await sb.from("events").select("*").in("id", eventIds) : { data: [] };
  if (eventsError) return { ok: false, error: eventsError.message };
  const byId = new Map((events || []).map((e) => [e.id, e]));
  for (const row of scheduled || []) {
    const found = byId.get(row.event_id);
    const event = found?.project_id === row.project_id ? found : null;
    const verdict = scheduleVerdict({ schedule: row.schedule, scheduledAt: row.scheduled_at, event, eventStart: event ? eventStart(event).start : null, now });
    if (verdict.wait) {
      if (new Date(row.scheduled_at || 0).getTime() !== verdict.wait.getTime()) await move(sb, row.id, ["scheduled"], { scheduled_at: verdict.wait.toISOString() });
      continue;
    }
    const { problems } = verdict.start ? await problemsOf(sb, campaignModel(row)) : { problems: [] };
    const stop = verdict.stop || problems[0];
    if (stop) {
      if (await move(sb, row.id, ["scheduled"], { status: "paused", error: stop })) counts.held += 1;
    } else if (await move(sb, row.id, ["scheduled"], { status: "sending", started_at: now.toISOString(), error: null })) counts.started += 1;
  }

  const { data: waiting, error: waitingError } = await sb.from("campaigns").select("id").eq("status", "sending").is("expanded_at", null).is("deleted_at", null).order("started_at").limit(20);
  if (waitingError) return { ok: false, error: waitingError.message, ...counts };
  for (const row of waiting || []) {
    if (Date.now() > until) break;
    try {
      if (await expandCampaign(sb, row)) counts.listed += 1;
    } catch (e) {
      // The lease runs out and the list is tried again.
      console.error("[campaigns.expand]", row.id, e);
    }
  }
  const { data: finished, error: finishError } = await sb.rpc("finish_campaigns");
  if (finishError) return { ok: false, error: finishError.message, ...counts };
  return { ok: true, ...counts, finished };
}

const invalid = (message, status = 409) => new ApiError("invalid_state", status, message);

// The buttons on a campaign. Returns { campaign, kick } where kick asks the caller to start sending right away.
export async function runCampaignAction(sb, row, action, { schedule = {}, userId = null, userEmail = "", now = new Date(), request = null } = {}) {
  const campaign = campaignModel(row);
  if (!mayRun(action)) throw invalid(SENDING_OFF);
  if (action === "test") return { campaign: row, test: await sendTest(sb, campaign, { to: userEmail, request }) };

  if (action === "send" || action === "schedule") {
    if (!["draft", ...(action === "send" ? ["scheduled"] : [])].includes(campaign.status)) throw invalid(action === "send" ? "This campaign has already gone out." : "Only a draft can be scheduled.");
    const plan = action === "schedule" ? { mode: schedule.mode || "at", ...(schedule.at ? { at: schedule.at } : {}), ...(schedule.minutes != null ? { minutes: Math.round(Number(schedule.minutes)) } : {}) } : { mode: "now" };
    const { problems } = await problemsOf(sb, { ...campaign, schedule: plan });
    if (problems.length) throw invalid(problems[0]);
    if (action === "schedule") {
      const event = await loadEvent(sb, campaign);
      const at = scheduleTime(plan, event ? eventStart(event).start : null);
      if (!at) throw invalid(plan.mode === "at" ? "Pick a send date and time first." : "The event needs a date first.", 400);
      if (at <= now) throw invalid("That time has already passed.", 400);
      const moved = await move(sb, campaign.id, ["draft"], { status: "scheduled", schedule: plan, scheduled_at: at.toISOString(), error: null });
      if (!moved) throw invalid("This campaign changed in the meantime. Reload it.");
      return { campaign: moved };
    }
    const audience = await previewAudience(sb, campaign);
    if (!audience.willGet) throw invalid(audience.total ? `Nobody on this list can be sent this. Most common reason: ${audience.reasons[0].label.toLowerCase()}.` : "There is nobody on this list yet.");
    const moved = await move(sb, campaign.id, ["draft", "scheduled"], { status: "sending", schedule: plan, scheduled_at: null, started_at: now.toISOString(), error: null, ...(userId && !row.created_by ? { created_by: userId } : {}) });
    if (!moved) throw invalid("This campaign is already on its way.");
    return { campaign: moved, kick: true };
  }
  if (action === "unschedule") {
    const moved = await move(sb, campaign.id, ["scheduled"], { status: "draft", scheduled_at: null });
    if (!moved) throw invalid("Only a scheduled campaign can be unscheduled.");
    return { campaign: moved };
  }
  if (action === "pause") {
    const moved = await move(sb, campaign.id, ["sending"], { status: "paused" });
    if (!moved) throw invalid("Only a campaign that is being sent can be paused.");
    return { campaign: moved };
  }
  if (action === "resume") {
    if (!row.expanded_at) throw invalid("Move this back to draft first.");
    const moved = await move(sb, campaign.id, ["paused"], { status: "sending", error: null });
    if (!moved) throw invalid("Only a paused campaign can be resumed.");
    return { campaign: moved, kick: true };
  }
  if (action === "stop") {
    if (!["sending", "paused"].includes(campaign.status) || !row.expanded_at) throw invalid("There is nothing left to stop.");
    must(await sb.from("message_sends").update({ status: "skipped", reason: "cancelled" }).eq("source", "campaign").eq("source_id", campaign.id).eq("status", "queued"), "stop");
    const moved = await move(sb, campaign.id, ["sending", "paused"], { status: "sending", error: null });
    must(await sb.rpc("finish_campaigns"), "finish");
    return { campaign: moved, kick: true };
  }
  if (action === "retry") {
    must(await sb.from("message_sends").update({ status: "queued", attempts: 0, send_after: now.toISOString() }).eq("source", "campaign").eq("source_id", campaign.id).eq("status", "failed").eq("channel", "email"), "retry");
    const moved = await move(sb, campaign.id, ["sent", "sending"], { status: "sending" });
    if (!moved) throw invalid("Only a sent campaign can be tried again.");
    return { campaign: moved, kick: true };
  }
  if (action === "draft") {
    // Only while nobody has been sent anything: held-back sends, and old campaigns that were only ever marked as sent.
    if (row.expanded_at) throw invalid("This has already gone to people. Duplicate it to send it again.");
    const moved = await move(sb, campaign.id, ["paused", "sent"], { status: "draft", scheduled_at: null, sent_at: null, started_at: null, error: null });
    if (!moved) throw invalid("This campaign is already a draft.");
    return { campaign: moved };
  }
  throw new ApiError("invalid_request", 400, "Unknown action.");
}

// One email to the person who asked, built exactly like the real one but with links that do nothing for anyone else.
async function sendTest(sb, campaign, { to, request }) {
  if (campaign.channel !== "email") throw invalid("Test sends are for email.", 400);
  if (!to) throw invalid("Your account has no email address.", 400);
  const { problems } = await problemsOf(sb, campaign);
  const blocking = problems.filter((p) => !p.startsWith("Add your postal address"));
  if (blocking.length) throw invalid(blocking[0]);
  const baseUrl = guestBaseUrl(request);
  const row = { id: "test", project_id: campaign.projectId, event_id: campaign.eventId, source: "campaign", source_id: campaign.id, channel: "email", name: to.split("@")[0], address: to, variant: "", attempts: 1, send_after: new Date().toISOString() };
  const context = await loadContext(sb, [row]);
  const sender = context.senders.get(campaign.projectId);
  // Tests aren't counted, so their links go straight where they point.
  context.senders.set(campaign.projectId, { ...sender, track: false });
  const message = composeMessage(row, context, { baseUrl });
  if (message.skip) throw invalid(reasonLabel(message.skip));
  const result = await sendSuiteEmail({ template: "events.campaign_test", to, subject: `[Test] ${message.email.subject}`, html: message.email.html, from: fromHeader(sender.name), replyTo: sender.replyTo });
  if (!result.ok) throw new ApiError("send_failed", 502, result.error === "not_configured" ? "Email isn't set up on this server." : "The test couldn't be sent. Try again.");
  return { to };
}

