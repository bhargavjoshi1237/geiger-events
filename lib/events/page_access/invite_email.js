import { eventWhen, eventWhere } from "../../guest_emails/copy.js";
import { emailShell, escapeHtml as esc, paragraph } from "../../sourcing/email.js";

const p = (text) => paragraph(esc(text));

// The organizer invites someone to a private event.
export function inviteEmail({ event, name = "", message = "", from = "", url }) {
  const when = eventWhen(event);
  const where = eventWhere(event);
  const subject = `You're invited to ${event.name}`;
  return {
    subject,
    html: emailShell({
      eyebrow: event.organizer || "Geiger Events",
      heading: subject,
      body:
        p(`Hi ${name || "there"},`) +
        p(`${from || event.organizer || "The organizer"} has invited you to ${event.name}, a private event.`) +
        (message ? `<blockquote style="margin:0 0 14px;padding:0 0 0 12px;border-left:3px solid #e5e7eb">${p(message)}</blockquote>` : "") +
        [when && p(`When: ${when}`), where && p(`Where: ${where}`)].filter(Boolean).join(""),
      cta: { url, label: "Open the invitation" },
      footer: "This link is personal, so please don't forward it.",
    }),
  };
}
