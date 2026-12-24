import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";
import { sendNotificationEmail } from "@/lib/email/notifications";
import { loadSenders } from "@/lib/messaging/context";
import { emailShell, escapeHtml as esc, paragraph } from "@/lib/sourcing/email";

export const p = (text) => paragraph(esc(text));
export { esc };

export const factTable = (facts) => {
  const body = facts.filter(([, value]) => value)
    .map(([label, value]) => `<tr><td style="padding:6px 0;color:#6b7280;font-size:13px;width:110px;vertical-align:top">${esc(label)}</td><td style="padding:6px 0;color:#111827;font-size:13px">${esc(value)}</td></tr>`).join("");
  return body ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #f0f0f0;border-bottom:1px solid #f0f0f0;margin:4px 0 18px">${body}</table>` : "";
};
export const eventFacts = (event) => factTable([["When", eventWhen(event)], ["Where", eventWhere(event)]]);

// The name guests know the organizer by.
export async function organizerName(sb, projectId, event) {
  return event?.organizer || (await loadSenders(sb, [projectId])).get(projectId)?.name || "The organizer";
}

// One email about an agenda, a speaker, a partner or an affiliate. `mail` is { subject, heading, name, body, cta, footer }.
export function sendConferenceEmail({ projectId, notification, to, organizer, mail, replyTo, key }) {
  return sendNotificationEmail({
    projectId, notification, template: `events.${notification}`, to, replyTo, idempotencyKey: key, subject: mail.subject,
    html: emailShell({ eyebrow: organizer || "Geiger Events", heading: mail.heading || mail.subject, body: p(`Hi ${mail.name || "there"},`) + mail.body, cta: mail.cta, footer: mail.footer }),
  });
}
