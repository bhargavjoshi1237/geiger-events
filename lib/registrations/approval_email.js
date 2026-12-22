import { emailShell, escapeHtml as esc, paragraph as p } from "../sourcing/email.js";

// "You're approved" mail with the link back to finish booking, rendered here and sent pre-rendered.
export function approvalEmail({ name, eventName, eventDate, url }) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(eventDate || "")
    ? new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${eventDate}T00:00:00Z`))
    : "";
  return {
    subject: `You're approved for ${eventName}`,
    html: emailShell({
      eyebrow: "Geiger Events",
      heading: `You're approved for ${eventName}`,
      body:
        p(`Hi ${esc(name || "there")},`) +
        p(`The organiser has approved your place at <strong>${esc(eventName)}</strong>${day ? ` on ${esc(day)}` : ""}. Finish your booking to get your ticket.`),
      cta: { url, label: "Finish booking" },
      footer: "You're receiving this because you asked for a place at this event. Use the email address this was sent to when you book.",
    }),
  };
}
