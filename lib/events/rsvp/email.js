import { eventWhen, eventWhere, joinLink } from "../../guest_emails/copy.js";
import { emailShell, escapeHtml as esc, paragraph } from "../../sourcing/email.js";
import { safeZone } from "../../meetings/time.js";

const p = (text) => paragraph(esc(text));

export function claimBy(expiresAt, timezone) {
  const zone = safeZone(timezone);
  return `${new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", hour12: true, timeZone: zone }).format(new Date(expiresAt))} (${zone.replace(/_/g, " ")})`;
}

function facts(event, { join = false } = {}) {
  const link = join ? joinLink(event) : "";
  const rows = [["When", esc(eventWhen(event))], ["Where", esc(eventWhere(event))], ["Join online", link && `<a href="${esc(link)}" style="color:#111827">${esc(link)}</a>`]]
    .filter(([, value]) => value)
    .map(([label, value]) => `<tr><td style="padding:6px 0;color:#6b7280;font-size:13px;width:110px;vertical-align:top">${label}</td><td style="padding:6px 0;color:#111827;font-size:13px">${value}</td></tr>`)
    .join("");
  return rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #f0f0f0;border-bottom:1px solid #f0f0f0;margin:4px 0 18px">${rows}</table>` : "";
}

const KINDS = {
  Confirmed: (c) => ({
    subject: `You're going to ${c.event.name}`,
    body: p(c.party > 1 ? `Your places are confirmed for ${c.party} people.` : "Your place is confirmed.") + facts(c.event, { join: true }) +
      (c.qrUrl ? `<div style="margin:4px 0 18px"><img src="${esc(c.qrUrl)}" width="180" height="180" alt="Your check-in code" style="display:block;border:1px solid #e5e7eb;border-radius:8px"></div>${p("Show this code at the door.")}` : ""),
    label: c.canChange ? "See or change your RSVP" : "See your RSVP",
  }),
  Maybe: (c) => ({
    subject: `You said maybe to ${c.event.name}`,
    body: p("Thanks for letting the organizer know. A maybe doesn't hold a place, so please answer when you're sure.") + facts(c.event),
    label: "Change your answer",
  }),
  Pending: (c) => ({
    subject: `We've received your request for ${c.event.name}`,
    body: p("The organizer approves each guest. We'll email you when they decide.") + facts(c.event),
    label: "See your request",
  }),
  Waitlisted: (c) => ({
    subject: `You're on the waitlist for ${c.event.name}`,
    body: p(`${c.event.name} is full right now${c.position ? `, and you're number ${c.position} in line` : ""}. We'll email you if a place opens.`) + facts(c.event),
    label: "See your place in line",
  }),
  Cancelled: (c) => ({
    subject: `You're not going to ${c.event.name}`,
    body: p("The organizer knows you can't make it, and any place you had has been given back.") + facts(c.event),
    label: "Change your answer",
  }),
  offer: (c) => ({
    subject: `A place has opened at ${c.event.name}`,
    body: p(c.sells
      ? `Tickets are available again and you're next in line. Please book by ${c.claimBy}. After that we'll tell the next person and take you off the waitlist. Tickets go to whoever books first, so don't leave it too long.`
      : `You're next in line, and we're holding ${c.party > 1 ? `${c.party} places` : "a place"} for you until ${c.claimBy}. If you don't claim it by then, it goes to the next person and you'll come off the waitlist.`) + facts(c.event),
    label: c.sells ? "Book your ticket" : "Claim your place",
  }),
  link: (c) => ({
    subject: `Your RSVP for ${c.event.name}`,
    body: p("Someone tried to RSVP with this address again. You've already answered, so use this link to see or change it. If it wasn't you, there's nothing to do.") + facts(c.event),
    label: "See your RSVP",
  }),
};

// { subject, html } for one guest. `event` is the table row; `kind` is a registration status, "offer" or "link".
export function rsvpEmail(kind, { event, name, party = 1, position = null, expiresAt = null, url, qrUrl = "", sells = false, canChange = true }) {
  const build = KINDS[kind];
  if (!build) return null;
  const { subject, body, label } = build({ event, party, position, qrUrl, sells, canChange, claimBy: expiresAt ? claimBy(expiresAt, event.timezone) : "" });
  return {
    subject,
    html: emailShell({
      eyebrow: event.organizer || "Geiger Events",
      heading: subject,
      body: p(`Hi ${name || "there"},`) + body,
      cta: { url, label },
      footer: `You're receiving this because you answered an invitation to ${event.name}. The link is personal, so please don't forward it.`,
    }),
  };
}
