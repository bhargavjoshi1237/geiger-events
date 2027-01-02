// Wording for the emails that tell the team what needs them, and the guest that the team answered. Pure.

import { emailShell, escapeHtml as esc, paragraph } from "../sourcing/email.js";

const MAX_NAMES = 10;
const MAX_TEXT = 1200;

const p = (text) => paragraph(esc(text));
const quote = (text) => {
  const short = String(text || "").trim();
  const shown = short.length > MAX_TEXT ? `${short.slice(0, MAX_TEXT).trimEnd()}…` : short;
  return `<div style="margin:0 0 18px;padding:12px 14px;border-left:3px solid #d1d5db;background:#f9fafb;font-size:14px;line-height:1.5;color:#374151;white-space:pre-wrap">${esc(shown)}</div>`;
};
const count = (n) => Number(n || 0).toLocaleString("en-US");
const TEAM_FOOTER = "You're getting this because you help run this project. Turn it off for the whole team under Settings, Notifications.";

// People waiting for approval at one event.
export function approvalEmail({ eventName, people, url }) {
  const names = people.slice(0, MAX_NAMES).map((r) => [r.name, r.email].filter(Boolean).join(", ")).filter(Boolean);
  const more = people.length - names.length;
  const who = people.length === 1 ? `${people[0].name || people[0].email || "Someone"} is` : `${count(people.length)} people are`;
  return {
    subject: `${who} waiting for your approval: ${eventName}`,
    html: emailShell({
      eyebrow: "Geiger Events",
      heading: `${who} waiting for your approval`,
      body: p(`They asked to attend ${eventName}. They hear from us as soon as you decide.`) +
        `<ul style="margin:0 0 18px;padding-left:18px;font-size:14px;line-height:1.7;color:#374151">${names.map((n) => `<li>${esc(n)}</li>`).join("")}${more > 0 ? `<li>and ${count(more)} more</li>` : ""}</ul>`,
      cta: { url, label: "Review requests" },
      footer: TEAM_FOOTER,
    }),
  };
}

// A guest wrote to the team from their account.
export function guestMessageEmail({ name, email, subject, text, eventName, url }) {
  const who = name || email || "A guest";
  return {
    subject: `${who} sent you a message: ${subject}`,
    html: emailShell({
      eyebrow: "Geiger Events",
      heading: `${who} sent you a message`,
      body: p([subject, eventName].filter(Boolean).join(" · ")) + quote(text),
      cta: { url, label: "Read and answer" },
      footer: `Answer from your inbox, so the guest sees it in their account. ${TEAM_FOOTER}`,
    }),
  };
}

// The team answered. `organizer` is the name the guest knows them by.
export function teamReplyEmail({ name, organizer, subject, text, url }) {
  const from = organizer || "The organiser";
  return {
    subject: `${from} answered: ${subject}`,
    html: emailShell({
      eyebrow: organizer || "Geiger Events",
      heading: `${from} answered your message`,
      body: p(`Hi ${name || "there"},`) + quote(text),
      cta: { url, label: "Open the conversation" },
      footer: "You're getting this because you wrote to the organiser from your account. Answer there, not by replying to this email.",
    }),
  };
}

export const itemName = (item, parent = null) => [parent?.name || item.name, item.variant_label].filter(Boolean).join(", ") || "An item";

// Stock that reached its "Reorder at" number.
export function lowStockEmail({ item, onHand, reorderAt, url }) {
  const left = onHand > 0 ? `${count(onHand)} left` : "none left";
  return {
    subject: `Running low: ${item} (${left})`,
    html: emailShell({
      eyebrow: "Geiger Events",
      heading: `${item}: ${left}`,
      body: p(`You asked to hear when it falls to ${count(reorderAt)}. You won't get another email about it until it has been restocked and runs low again.`),
      cta: { url, label: "Open inventory" },
      footer: TEAM_FOOTER,
    }),
  };
}
