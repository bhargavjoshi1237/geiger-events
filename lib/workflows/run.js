import { loadOptouts } from "@/lib/campaigns/audience";
import { textingState } from "@/lib/campaigns/server";
import { eventWhen } from "@/lib/guest_emails/copy";
import { loadSenders } from "@/lib/messaging/context";
import { pickRecipients, reasonLabel } from "@/lib/messaging/people";
import { fillTags, mergeValues } from "@/lib/messaging/render";
import { safePost } from "@/lib/net/safe_post";
import { notifyWorkflowMessage } from "@/lib/notifications/server";

import { CONTACT_FIELDS, runnableSteps, stepProblem } from "./check.js";
import { checkCondition, waitMs } from "./conditions.js";
import { loadFacts } from "./facts.js";

const LATE_MS = 48 * 3_600_000;
const MAX_TRIES = 5;

async function rows(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
}

const done = (note = "") => ({ status: "Success", note });
const skipped = (note) => ({ status: "Skipped", note });
const failed = (note) => ({ status: "Failed", note });

// One row in the message queue; the queue sends it, retries it and respects opt-outs.
async function queueMessage(sb, run, step, facts, channel, content) {
  const sender = (await loadSenders(sb, [run.project_id])).get(run.project_id);
  const [picked] = pickRecipients([facts.person], { channel, consentOnly: false, optouts: await loadOptouts(sb, run.project_id, channel), countryCode: sender?.countryCode });
  await rows(sb.from("message_sends").upsert({
    project_id: run.project_id, event_id: run.event_id, source: "workflow", source_id: run.workflow_id, step: String(step.id || ""), channel,
    contact_id: facts.person.contactId, name: facts.person.name, address: picked.address, content,
    dedupe_key: `workflow:${run.id}:${step.id}`, status: picked.skip ? "skipped" : "queued", reason: picked.skip || null,
  }, { onConflict: "dedupe_key", ignoreDuplicates: true }), "queue");
  return picked.skip ? skipped(`${reasonLabel(picked.skip)}.`) : done(`Queued for ${picked.address}.`);
}

// The guest's contact card, made on the spot when they don't have one yet.
async function contactFor(sb, run, facts) {
  if (facts.contact) return facts.contact;
  if (!facts.person.email) return null;
  return rows(sb.from("contacts").insert({ project_id: run.project_id, name: facts.person.name, email: facts.person.email, phone: facts.person.phone || null, metadata: { source: "workflow" } }).select("*").single(), "contact");
}

const ACTIONS = {
  "send.email": async (sb, run, step, facts) => {
    const c = step.config || {};
    let content = { subject: c.subject, body: c.body, blocks: [], greeting: c.greeting !== false };
    if (c.templateId) {
      const template = await rows(sb.from("campaign_assets").select("config").eq("id", c.templateId).eq("project_id", run.project_id).eq("module", "template").is("deleted_at", null).maybeSingle(), "template");
      if (!template) return failed("Its email template was deleted.");
      content = { ...template.config, ...(String(c.subject || "").trim() ? { subject: c.subject } : {}) };
    }
    return queueMessage(sb, run, step, facts, "email", content);
  },
  "send.sms": async (sb, run, step, facts) => {
    const texting = await textingState(sb, run.project_id);
    const problem = stepProblem(step, { trigger: run.trigger, texting });
    return problem ? failed(`${problem.charAt(0).toUpperCase()}${problem.slice(1)}`) : queueMessage(sb, run, step, facts, "sms", { body: step.config.message });
  },
  "tag.add": async (sb, run, step, facts) => {
    const contact = await contactFor(sb, run, facts);
    if (!contact) return skipped("There's no email address to file a contact under.");
    await rows(sb.rpc("set_contact_tag", { p_contact: contact.id, p_tag: step.config.tag.trim(), p_on: true }), "tag");
    return done();
  },
  "tag.remove": async (sb, run, step, facts) => {
    if (!facts.contact) return skipped("They aren't in your contacts.");
    await rows(sb.rpc("set_contact_tag", { p_contact: facts.contact.id, p_tag: step.config.tag.trim(), p_on: false }), "tag");
    return done();
  },
  "segment.add": async (sb, run, step, facts) => {
    let id = step.config.segmentId;
    if (!id) id = (await rows(sb.from("contact_segments").select("id").eq("project_id", run.project_id).ilike("name", String(step.config.segment).trim().replace(/[%_\\]/g, "\\$&")).is("deleted_at", null).limit(1), "segment"))[0]?.id;
    if (!id) return failed("That segment doesn't exist.");
    const contact = await contactFor(sb, run, facts);
    if (!contact) return skipped("There's no email address to file a contact under.");
    return (await rows(sb.rpc("add_to_segment", { p_project: run.project_id, p_segment: id, p_contact: contact.id }), "segment")) ? done() : failed("That segment was deleted.");
  },
  "field.update": async (sb, run, step, facts) => {
    const contact = await contactFor(sb, run, facts);
    if (!contact) return skipped("There's no email address to file a contact under.");
    const value = fillTags(step.config.value, valuesOf(facts)).trim();
    await rows(sb.from("contacts").update({ [CONTACT_FIELDS[step.config.field]]: value || null, updated_at: new Date().toISOString() }).eq("id", contact.id).eq("project_id", run.project_id), "field");
    return done(value ? `${step.config.field}: ${value}` : `${step.config.field} cleared.`);
  },
  "staff.notify": async (sb, run, step, facts, workflow) => {
    const sent = await notifyWorkflowMessage({ projectId: run.project_id, eventId: run.event_id, eventName: facts.event?.name, workflowName: workflow.name, message: fillTags(step.config.message, valuesOf(facts)), key: `${run.id}:${step.id}` });
    return sent ? done("Your team was notified.") : failed("Your team couldn't be notified.");
  },
  "http.webhook": async (sb, run, step, facts) => {
    const result = await safePost(step.config.url, {
      id: `${run.id}:${step.id}`, type: run.trigger, workflowId: run.workflow_id, occurredAt: run.started_at,
      data: {
        guest: facts.person.email || facts.person.name ? { name: facts.person.name, email: facts.person.email } : null,
        event: facts.event ? { id: facts.event.id, name: facts.event.name, date: facts.event.event_date, time: facts.event.event_time, timezone: facts.event.timezone } : null,
        order: facts.order ? { id: facts.order.id, total: facts.total, tickets: facts.tickets } : null,
      },
    }, { secret: step.config.secret, method: step.config.method === "PUT" ? "PUT" : "POST", headers: { "Geiger-Event-Id": `${run.id}:${step.id}` } });
    if (result.ok) return done("Delivered.");
    return result.permanent ? failed(result.error) : { status: "Retry", note: result.error };
  },
};

const valuesOf = (facts) => mergeValues({ name: facts.person.name, email: facts.person.email, event: facts.event, eventWhen: facts.event ? eventWhen(facts.event) : "", ticketType: facts.tickets[0] || "", organizer: "" });

// Carries one run on from where it stopped. Each step is written down before the next begins, so a crash repeats at most one,
// and that one is safe to repeat: messages, notifications and webhooks carry the run's own key.
export async function advanceRun(sb, run, workflow, { now = new Date() } = {}) {
  const steps = run.metadata?.steps || [];
  const data = run.metadata?.data || {};
  const log = Array.isArray(run.steps_log) ? [...run.steps_log] : [];
  let cursor = run.cursor;
  const save = (patch) => rows(sb.from("workflow_runs").update({ steps_log: log, cursor, steps_completed: log.filter((l) => l.status === "Success").length, ...patch }).eq("id", run.id).eq("status", "Running"), "run");
  const close = (status, error = null) => save({ status, error, finished_at: new Date().toISOString(), lease_until: null, wake_at: null, duration_ms: log.reduce((n, l) => n + (l.durationMs || 0), 0) });

  if (now - new Date(run.wake_at) > LATE_MS) return close("Skipped", "Its moment had passed by the time it could go on.");
  let facts = await loadFacts(sb, { projectId: run.project_id, eventId: run.event_id, data });
  const cancelled = !facts.event ? run.event_id : facts.event.deleted_at || facts.event.status === "Cancelled";
  // Nobody should hear "see you soon" about an event that was called off while the workflow waited.
  if (cancelled && (["event.starting_soon", "event.published"].includes(run.trigger) || log.some((l) => l.type === "flow.wait"))) return close("Skipped", "The event was cancelled.");

  while (cursor < steps.length) {
    const step = steps[cursor];
    const started = Date.now();
    const note = (outcome) => log.push({ stepId: step.id, kind: step.kind, type: step.type, status: outcome.status, durationMs: Date.now() - started, ...(outcome.status === "Failed" ? { error: outcome.note } : outcome.note ? { note: outcome.note } : {}) });

    if (step.type === "flow.wait") {
      const ms = waitMs(step.config);
      note(done(`Waits ${step.config.amount} ${step.config.unit || "hours"}.`));
      cursor += 1;
      if (ms > 0) return save({ wake_at: new Date(now.getTime() + ms).toISOString(), lease_until: null, attempts: 0 });
      continue;
    }
    if (step.kind === "condition") {
      const result = checkCondition(step, facts);
      cursor += 1;
      if (!result.met) {
        note(skipped(result.why));
        return close(log.some((l) => l.kind === "action" && l.status === "Success" && l.type !== "flow.wait") ? "Success" : "Skipped");
      }
      note(done());
      continue;
    }
    const problem = stepProblem(step, { trigger: run.trigger });
    let outcome;
    if (problem) outcome = failed(`${problem.charAt(0).toUpperCase()}${problem.slice(1)}`);
    else {
      try {
        outcome = await ACTIONS[step.type](sb, run, step, facts, workflow);
      } catch (e) {
        console.error("[workflows.step]", step.type, e);
        outcome = { status: "Retry", note: "Something went wrong on our side." };
      }
    }
    if (outcome.status === "Retry" && run.attempts < MAX_TRIES) return save({ wake_at: new Date(now.getTime() + 2 ** run.attempts * 60_000).toISOString(), lease_until: null });
    if (outcome.status === "Retry") outcome = failed(outcome.note);
    note(outcome);
    cursor += 1;
    if (outcome.status === "Failed") return close("Failed", outcome.note);
    await save({ attempts: 0 });
    if (["tag.add", "tag.remove", "field.update"].includes(step.type)) facts = await loadFacts(sb, { projectId: run.project_id, eventId: run.event_id, data });
  }
  return close(log.some((l) => l.kind === "action" && l.status === "Success") ? "Success" : "Skipped");
}

// What the history shows about a run, in the words of the screen.
async function contextOf(sb, item, event) {
  const order = item.data.orderId ? await rows(sb.from("event_orders").select("ticket_name,quantity,total").eq("id", item.data.orderId).maybeSingle(), "order") : null;
  return Object.fromEntries(Object.entries({
    Guest: [item.data.name, item.data.email && `(${item.data.email})`].filter(Boolean).join(" "),
    Event: event?.name, Tickets: order ? `${order.quantity} × ${order.ticket_name}` : "", Total: order ? Number(order.total).toFixed(2) : "", Refund: item.data.amount ? Number(item.data.amount).toFixed(2) : "",
  }).filter(([, v]) => v));
}

// Starts a run for every active workflow waiting for this outbox event. The key makes a second look at the same event harmless.
export async function startRuns(sb, item, event) {
  let query = sb.from("workflows").select("*").eq("project_id", item.project_id).eq("status", "Active").eq("trigger", item.type).not("activated_at", "is", null).is("deleted_at", null);
  if (item.workflow_id) query = query.eq("id", item.workflow_id);
  let started = 0;
  for (const workflow of await rows(query, "workflows")) {
    if (workflow.scope === "event" && workflow.event_id !== item.event_id) continue;
    // The steps are copied into the run, so editing the workflow never changes one that is under way.
    const steps = runnableSteps(workflow.steps).map(({ id, kind, type, config }, i) => ({ id: id || `s${i}`, kind, type, config: config || {} }));
    if (!steps.length) continue;
    const id = await rows(sb.rpc("start_workflow_run", { p_workflow: workflow.id, p_key: `${workflow.id}:${item.id}`, p_event: item.event_id, p_steps_total: steps.length, p_context: await contextOf(sb, item, event), p_metadata: { steps, data: item.data } }), "start");
    if (id) started += 1;
  }
  return started;
}

export async function advanceRuns(sb, { now = new Date(), budgetMs = 20_000 } = {}) {
  const until = Date.now() + budgetMs;
  let count = 0;
  while (Date.now() < until) {
    const claimed = await rows(sb.rpc("claim_workflow_runs", { p_limit: 25 }), "claim");
    if (!claimed?.length) break;
    const workflows = new Map((await rows(sb.from("workflows").select("id,name").in("id", [...new Set(claimed.map((r) => r.workflow_id))]), "workflows")).map((w) => [w.id, w]));
    await Promise.all(claimed.map(async (run) => {
      try {
        await advanceRun(sb, run, workflows.get(run.workflow_id) || {}, { now });
        count += 1;
      } catch (e) {
        console.error("[workflows.run]", run.id, e);
        if (run.attempts >= MAX_TRIES * 2) await sb.from("workflow_runs").update({ status: "Failed", error: "Something went wrong and it couldn't go on.", finished_at: now.toISOString(), lease_until: null }).eq("id", run.id);
      }
    }));
    if (claimed.length < 25) break;
  }
  return count;
}
