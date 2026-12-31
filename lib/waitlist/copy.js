import { money } from "../guest_emails/copy.js";
import { safeZone } from "../meetings/time.js";
import { fmtWhen } from "../push/server/time.js";
import { emailShell, escapeHtml as esc, paragraph } from "../sourcing/email.js";

// Wording for the waiting list's emails. Pure.

const p = (text) => paragraph(esc(text));

const MESSAGES = {
  joined: (c) => ({
    subject: `You're on the waitlist for ${c.name}`,
    heading: "You're on the waitlist",
    lines: [
      `${c.name} is sold out right now, so we've added you to the waitlist${c.place} for ${c.tickets}.`,
      "Use the link below to see your place in line or to leave the list.",
    ],
    label: "See My Place",
  }),
  link: (c) => ({
    subject: `Your place on the waitlist for ${c.name}`,
    heading: "You're already on the waitlist",
    lines: [`You're waiting for ${c.tickets} at ${c.name}${c.place}. Use the link below to see your place in line or to leave the list.`],
    label: "See My Place",
  }),
  may_hold: (c) => ({
    subject: `Hold your card for a place at ${c.name}`,
    heading: "You can now hold your card",
    lines: [
      `You're near the front of the waitlist for ${c.name}. Put a card on hold and, if a place opens up, your tickets are booked right away.`,
      "You're only charged if you get a place. Without a card on hold, places go to the people in line who have one.",
    ],
    label: "Hold My Card",
  }),
  held: (c) => ({
    subject: `Your card is on hold for ${c.name}`,
    heading: "Your card is on hold",
    lines: [
      `${c.amount ? `${c.amount} is` : "The price is"} on hold for ${c.tickets} at ${c.name}. You haven't been charged.`,
      `If a place opens up, we'll charge the card and send your tickets by email. If not, we let the hold go${c.holdUntil ? ` on ${c.holdUntil}` : ""}. You can let it go sooner from the link below.`,
    ],
    label: "See My Place",
  }),
  offered: (c) => ({
    subject: `A place opened up at ${c.name}`,
    heading: "A place opened up for you",
    lines: [
      `Good news: ${c.tickets} at ${c.name} can be yours. We're keeping ${c.many ? "them" : "it"} for you${c.offerUntil ? ` until ${c.offerUntil}` : ""}.`,
      "After that, the place goes to the next person in line.",
    ],
    label: "Get My Tickets",
  }),
  offer_ended: (c) => ({
    subject: `Your place at ${c.name} has gone to the next person`,
    heading: "Your offer has ended",
    lines: [`The time to claim ${c.tickets} at ${c.name} ran out, so the place has gone to the next person in line. You haven't been charged.`],
    label: "See The Waitlist",
  }),
  hold_ended: (c) => ({
    subject: `Your card is no longer on hold for ${c.name}`,
    heading: "We've let your card go",
    lines: [
      `No place opened up for you at ${c.name} in time, so your card is no longer on hold and you haven't been charged. If your bank still shows a pending amount, it disappears within a few days.`,
      "You keep your place in line. The link below shows whether you can hold a card again.",
    ],
    label: "See My Place",
  }),
  charge_failed: (c) => ({
    subject: `We couldn't charge your card for ${c.name}`,
    heading: "Your card couldn't be charged",
    lines: [
      `A place opened up at ${c.name}, but your bank refused the charge, so it went to the next person in line. You haven't been charged.`,
      "You keep your place in line and can put another card on hold.",
    ],
    label: "Use Another Card",
  }),
};

export function waitlistEmail(kind, { entry, event, url }) {
  const zone = safeZone(event.timezone);
  const at = (time) => (time ? `${fmtWhen(new Date(time), zone)} (${zone.replace(/_/g, " ")})` : "");
  const message = MESSAGES[kind]({
    name: event.name || "the event",
    place: entry.place ? ` at number ${entry.place}` : "",
    tickets: `${entry.quantity} × ${entry.ticket_name || "Ticket"}`,
    many: entry.quantity > 1,
    amount: entry.amount ? money(entry.amount, entry.currency) : "",
    holdUntil: at(entry.hold_until),
    offerUntil: at(entry.offer_until),
  });
  return {
    subject: message.subject,
    html: emailShell({
      eyebrow: "Geiger Events",
      heading: message.heading,
      body: p(`Hi ${entry.name || "there"},`) + message.lines.map(p).join(""),
      cta: { url, label: message.label },
      footer: "You're receiving this because you joined this event's waitlist. The link is private to you, so please don't share it.",
    }),
  };
}
