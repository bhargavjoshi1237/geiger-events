// What a workflow step can do, and what still stops a workflow from running. Pure; shared by the builder and the server.

import { checkWebhookUrl } from "../api_webhooks/url.js";
import { unknownTags } from "../messaging/render.js";

// Triggers with a guest behind them. The rest only know the event.
const WITH_GUEST = new Set(["ticket.purchased", "registration.submitted", "rsvp.confirmed", "refund.issued", "payment.failed", "attendee.checked_in", "waitlist.joined", "event.starting_soon", "attendee.no_show"]);
const NEEDS_GUEST = new Set(["send.email", "send.sms", "tag.add", "tag.remove", "segment.add", "field.update", "if.buyer_attribute", "if.has_tag", "if.ticket_type", "if.order_amount"]);
const KNOWN = new Set([...NEEDS_GUEST, "staff.notify", "flow.wait", "http.webhook"]);

export const hasGuest = (trigger) => WITH_GUEST.has(trigger);

export const CONTACT_FIELDS = { "Job title": "title", Company: "company", Location: "location", Phone: "phone" };

// The triggers that look at the clock, with how many hours before the start or after it.
export const TIMED = { "event.starting_soon": { hours: 24, label: "Hours before the event starts", max: 720 }, "attendee.no_show": { hours: 3, label: "Hours after the event starts", max: 168 } };
export const timedHours = (trigger, config) => {
  const rule = TIMED[trigger];
  const hours = Number(config?.hours);
  return rule ? Math.min(rule.max, Math.max(1, Number.isFinite(hours) && String(config?.hours ?? "").trim() !== "" ? hours : rule.hours)) : 0;
};

const blank = (v) => !String(v ?? "").trim();

export function stepProblem(step, { trigger, templates = null, texting = null, segments = null } = {}) {
  const c = step.config || {};
  if (!KNOWN.has(step.type)) return "this step isn't available any more. Remove it.";
  if (NEEDS_GUEST.has(step.type) && !hasGuest(trigger)) return "this trigger has no guest, so there's nobody to do this for.";
  if (step.type === "send.email") {
    if (blank(c.templateId) && blank(c.body)) return "write the email or pick a template.";
    if (blank(c.templateId) && blank(c.subject)) return "write a subject.";
    if (!blank(c.templateId) && templates && !templates.some((t) => t.id === c.templateId)) return "its template was deleted. Pick another.";
    const unknown = unknownTags({ subject: c.subject, body: c.body });
    if (unknown.length) return `these tags don't exist: ${unknown.join(", ")}.`;
  }
  if (step.type === "send.sms") {
    if (blank(c.message)) return "write the text.";
    if (texting && !(texting.connected && texting.smsFrom)) return "connect Twilio and add a sender in SMS & WhatsApp settings.";
  }
  if ((step.type === "tag.add" || step.type === "tag.remove" || step.type === "if.has_tag") && blank(c.tag)) return "pick a tag.";
  if (step.type === "segment.add") {
    if (blank(c.segmentId) && blank(c.segment)) return "pick a segment.";
    if (segments && !blank(c.segmentId) && !segments.some((s) => s.id === c.segmentId)) return "its segment was deleted. Pick another.";
  }
  if (step.type === "staff.notify" && blank(c.message)) return "write the message for your team.";
  if (step.type === "if.ticket_type" && blank(c.ticketType)) return "type a ticket type.";
  if (step.type === "if.order_amount" && (blank(c.amount) || !Number.isFinite(Number(c.amount)))) return "type an amount.";
  if (step.type === "flow.wait" && !(Number(c.amount) > 0)) return "say how long to wait.";
  if (step.type === "field.update" && !CONTACT_FIELDS[c.field]) return "pick a field.";
  if (step.type === "http.webhook") {
    const target = checkWebhookUrl(c.url);
    if (!target.ok) return `${target.error.charAt(0).toLowerCase()}${target.error.slice(1)}`;
    if (blank(c.secret)) return "make a signing secret.";
  }
  return "";
}

export const runnableSteps = (steps) => (Array.isArray(steps) ? steps : []).filter((s) => s && s.kind !== "trigger" && !s.detached);

export function workflowProblems(workflow, context = {}) {
  const trigger = workflow.trigger || workflow.steps?.[0]?.type;
  const steps = runnableSteps(workflow.steps);
  const problems = [];
  if (!trigger) problems.push("Choose what starts it.");
  if (workflow.scope === "event" && !workflow.eventId) problems.push("Choose the event it applies to.");
  if (!steps.some((s) => s.kind === "action" && s.type !== "flow.wait")) problems.push("Add something for it to do.");
  steps.forEach((step, i) => {
    const problem = stepProblem(step, { ...context, trigger });
    if (problem) problems.push(`Step ${i + 1}: ${problem}`);
  });
  return problems;
}
