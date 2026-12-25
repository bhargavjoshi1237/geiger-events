// Wording for the emails guests rely on. Pure: everything a message needs arrives in `ctx`.

import { emailShell, escapeHtml as esc, paragraph } from "../sourcing/email.js";
import { eventStart, fmtWhen } from "../push/server/time.js";
import { safeZone } from "../meetings/time.js";

export const JOIN_LINK_PLACEHOLDER = "geiger.events/live/";

// The organiser's own join link, from a table row or a normalized event; the address older events were pre-filled with never worked, so it doesn't count.
export function joinLink(event) {
  if (!["Online", "Hybrid"].includes(event?.type)) return "";
  const link = String((event.metadata || event).hybrid?.joinLink || "").trim();
  return /^https?:\/\//i.test(link) && !link.includes(JOIN_LINK_PLACEHOLDER) ? link : "";
}

export function eventWhen(row) {
  const { start, hasTime } = eventStart(row);
  const zone = safeZone(row?.timezone);
  const when = fmtWhen(start, zone, { hasTime });
  return when && hasTime ? `${when} (${zone.replace(/_/g, " ")})` : when;
}

export const eventWhere = (row) => (row?.type === "Online" ? "Online" : [row?.venue, row?.address, row?.city].filter(Boolean).join(", "));

export function money(amount, currency) {
  const code = String(currency || "usd").toUpperCase();
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: code }).format(Number(amount) || 0);
  } catch {
    return `${(Number(amount) || 0).toFixed(2)} ${code}`;
  }
}

const p = (text) => paragraph(esc(text));
const link = (href, label) => `<a href="${esc(href)}" style="color:#111827">${esc(label || href)}</a>`;

function facts(rows) {
  const body = rows
    .filter(([, value]) => value)
    .map(
      ([label, value, html]) =>
        `<tr><td style="padding:6px 0;color:#6b7280;font-size:13px;width:110px;vertical-align:top">${esc(label)}</td><td style="padding:6px 0;color:#111827;font-size:13px">${html ? value : esc(value)}</td></tr>`,
    )
    .join("");
  return body
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #f0f0f0;border-bottom:1px solid #f0f0f0;margin:4px 0 18px">${body}</table>`
    : "";
}

function details(event) {
  const join = joinLink(event);
  return facts([
    ["When", eventWhen(event)],
    ["Where", eventWhere(event)],
    ["Join online", join && link(join), true],
  ]);
}

// What moved between the details guests last heard and now: [label, before, after].
export function eventChanges(before, event) {
  const old = { ...event, ...before, metadata: { ...event.metadata, hybrid: { joinLink: before?.joinLink || "" } } };
  const rows = [
    ["When", eventWhen(old), eventWhen(event)],
    ["Where", eventWhere(old), eventWhere(event)],
    ["Join online", joinLink(old), joinLink(event)],
  ];
  return rows.filter(([, a, b]) => a !== b);
}

const qr = (url) =>
  url
    ? `<div style="margin:4px 0 18px"><img src="${esc(url)}" width="180" height="180" alt="Your check-in code" style="display:block;border:1px solid #e5e7eb;border-radius:8px"></div>${p("Show this code at the door.")}`
    : "";

const page = (ctx, label = "View the event") => (ctx.eventUrl ? { url: ctx.eventUrl, label } : null);

const BUILD = {
  registration_confirmed: (c) => ({
    subject: `You're registered for ${c.name}`,
    heading: `You're registered for ${c.name}`,
    body: p("Your place is confirmed. Here's everything you need for the day.") + details(c.event) + qr(c.qrUrl),
    cta: page(c),
  }),
  registration_pending: (c) => ({
    subject: `We've received your request for ${c.name}`,
    heading: "Your request is with the organiser",
    body: p(`Thanks for asking to attend ${c.name}. The organiser approves each guest, and we'll email you as soon as they decide.`) + details({ ...c.event, metadata: {} }),
    cta: page(c),
  }),
  registration_declined: (c) => ({
    subject: `About your request for ${c.name}`,
    heading: "The organiser couldn't offer you a place",
    body: p(`Thanks for your interest in ${c.name}. The organiser wasn't able to confirm your place this time.`),
  }),
  waitlist_joined: (c) => ({
    subject: `You're on the waitlist for ${c.name}`,
    heading: "You're on the waitlist",
    body:
      p(`${c.name} is full right now, so we've added you to the waitlist${c.position ? ` at number ${c.position}` : ""}. We'll email you if a place opens up.`) +
      details({ ...c.event, metadata: {} }),
    cta: page(c),
  }),
  event_reminder: (c) => ({
    subject: `Reminder: ${c.name} is coming up`,
    heading: `${c.name} is coming up`,
    body: p("A quick reminder that you're booked in. Have your ticket ready when you arrive.") + details(c.event) + qr(c.qrUrl),
    cta: page(c),
  }),
  event_updated: (c) => ({
    subject: `${c.name}: details have changed`,
    heading: "The event details have changed",
    body:
      p(`The organiser has updated ${c.name}. Your booking is still valid.`) +
      facts(
        c.changes.flatMap(([label, before, after]) => [
          [`New: ${label.toLowerCase()}`, after ? (label === "Join online" ? link(after) : esc(after)) : "To be confirmed", true],
          [`Was: ${label.toLowerCase()}`, before],
        ]),
      ),
    cta: page(c),
  }),
  event_cancelled: (c) => ({
    subject: `Cancelled: ${c.name}`,
    heading: `${c.name} has been cancelled`,
    body:
      p("The organiser has cancelled this event, so please don't travel to it.") +
      facts([["Was planned for", eventWhen(c.event)], ["Where", eventWhere(c.event)]]) +
      (c.paid ? p("If you paid for a ticket, the organiser handles any refund. We'll email you when one is sent.") : ""),
  }),
  order_cancelled: (c) => ({
    subject: `Your order for ${c.name} was cancelled`,
    heading: "Your order was cancelled",
    body: p(`Your order for ${c.name} has been cancelled and its tickets can no longer be used.`) + facts([["Order", c.orderCode], ["Ticket", c.ticketName]]),
  }),
  refund_requested: (c) => ({
    subject: `We've received your refund request for ${c.name}`,
    heading: "Your refund request is with the organiser",
    body: p("The organiser will review it and we'll email you with their decision. Your tickets stay valid until then.") + facts([["Order", c.orderCode], ["Amount", c.amount]]),
  }),
  refund_processed: (c) => ({
    subject: `Your refund for ${c.name}`,
    heading: "Your refund has been recorded",
    body:
      p(`The organiser has refunded your order for ${c.name}. Card refunds usually take 5 to 10 working days to show on your statement.`) +
      facts([["Refund", c.amount], ["Order", c.orderCode]]) +
      (c.orderClosed ? p("The tickets on this order can no longer be used.") : ""),
  }),
  refund_declined: (c) => ({
    subject: `About your refund request for ${c.name}`,
    heading: "The organiser declined your refund request",
    body: p(`Your order for ${c.name} hasn't been refunded, and your tickets are still valid.`) + facts([["Order", c.orderCode]]),
  }),
  event_access_link: (c) => ({
    subject: `Your link to ${c.name}`,
    heading: `Open ${c.name}`,
    body: p("Use this button to open the private event page. The link is personal, so please don't forward it."),
    cta: { url: c.accessUrl, label: "Open the event" },
  }),
};

export const GUEST_EMAIL_KINDS = Object.keys(BUILD);

// { subject, html } for one message, or null for a kind this file doesn't write.
export function guestEmail(kind, ctx) {
  const build = BUILD[kind];
  if (!build) return null;
  const { subject, heading, body, cta } = build(ctx);
  return {
    subject,
    html: emailShell({
      eyebrow: ctx.organizer || "Geiger Events",
      heading,
      body: p(`Hi ${ctx.guestName || "there"},`) + body,
      cta,
      footer: `You're receiving this because you booked, registered for or asked about ${ctx.name}. Sent by Geiger Events for the organiser.`,
    }),
  };
}
