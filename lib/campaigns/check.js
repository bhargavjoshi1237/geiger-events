// What still stops a campaign from going out, in plain words. Shared by the editor and the server.

import { hasContent, toBlocks, unknownTags } from "../messaging/render.js";
import { TEMPLATE_SID } from "../messaging/twilio_ids.js";

const EVENT_TAG = /\{\{\s*(event_name|event_date|venue|event_link|ticket_type)\s*(\|[^{}]*)?\}\}/i;
const texts = (c) => [c?.subject, c?.previewText, c?.body, c?.pushTitle, ...toBlocks(c).flatMap((b) => [b.text, b.label, b.url]), ...Object.values(c?.template?.variables || {})];

export const isText = (channel) => channel === "sms" || channel === "whatsapp";

// `sender` = { footerAddress }, `texting` = { connected, smsFrom, whatsappFrom }, or null while they're still loading.
export function campaignProblems(campaign, { sender = null, texting = null } = {}) {
  const { channel = "email", type, content = {}, ab = {}, audience = {}, schedule = {}, eventId } = campaign;
  const problems = [];
  if (channel === "email") {
    if (!String(content.subject || "").trim()) problems.push("Write a subject.");
    if (!hasContent(content)) problems.push("Write the email.");
    if (sender && !sender.footerAddress && !(type === "reminder" && audience.source === "event")) {
      problems.push("Add your postal address in Deliverability. Anti-spam laws require it in marketing email.");
    }
  } else if (channel === "push") {
    if (!String(content.pushTitle || "").trim()) problems.push("Write a title.");
    if (!String(content.body || "").trim()) problems.push("Write the message.");
  } else {
    if (texting && !texting.connected) problems.push("Connect your Twilio account in SMS & WhatsApp settings.");
    else if (texting && !(channel === "sms" ? texting.smsFrom : texting.whatsappFrom)) problems.push(channel === "sms" ? "Add your text sender in SMS & WhatsApp settings." : "Add your WhatsApp sender in SMS & WhatsApp settings.");
    if (channel === "whatsapp") {
      if (!TEMPLATE_SID.test(content.template?.sid || "")) problems.push("Pick a WhatsApp template. WhatsApp only lets businesses start a conversation with an approved one.");
    } else if (!String(content.body || "").trim()) problems.push("Write the message.");
  }
  // A WhatsApp template's own words are Twilio's; only what fills its gaps is ours.
  const gaps = Object.values(content.template?.variables || {}).map(String);
  if (channel === "whatsapp" && gaps.some((v) => !v.trim())) problems.push("Fill in every gap in the template.");
  const all = channel === "whatsapp" ? [{ subject: gaps.join(" ").replace(/\{\{\s*rsvp_link\s*\}\}/g, "") }] : [content, ab.enabled ? { body: ab.variantB?.body, subject: ab.variantB?.subject } : null].filter(Boolean);
  const unknown = unknownTags(...all);
  if (unknown.length) problems.push(`These tags don't exist: ${unknown.join(", ")}.`);
  const needsEvent = type === "invite" || type === "reminder" || ["before_event", "after_event"].includes(schedule.mode) || toBlocks(content).some((b) => b.type === "event" || b.type === "rsvp");
  if (!eventId && (needsEvent || all.some((c) => texts(c).some((t) => EVENT_TAG.test(String(t || "")))))) problems.push("Choose the event this is about.");
  if (audience.source === "event" && !audience.eventId && !eventId) problems.push("Choose whose guests to write to.");
  if (ab.enabled && channel !== "push" && !String(ab.variantB?.subject || "").trim() && !String(ab.variantB?.body || "").trim()) problems.push("Write version B, or turn the A/B test off.");
  return problems;
}
