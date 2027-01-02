import { esc, p } from "@/lib/conference/mail";

const WORDS = {
  place: "You have a place",
  promoted: "A place opened and it's yours",
  moved: "The time or room has changed",
  cancelled: "This session is off",
  assigned: "Added to your schedule by the organizer",
  waiting: "You're on the waiting list",
};

export const sessionLine = (s) => [s.day || s.date, [s.start, s.end].filter(Boolean).join(" – "), s.room].filter(Boolean).join(" · ");

function list(items) {
  return items.map(({ session, news }) => `<div style="margin:0 0 12px;padding:12px 14px;border:1px solid #e5e7eb;border-radius:8px"><p style="margin:0;font-size:14px;font-weight:600;color:#111827">${esc(session.title)}</p><p style="margin:4px 0 0;font-size:13px;color:#6b7280">${esc(sessionLine(session))}</p>${news ? `<p style="margin:6px 0 0;font-size:13px;color:#374151">${esc(news)}</p>` : ""}</div>`).join("");
}

// News about someone's sessions. `items` is [{ session, notice, status }], several changes in one message.
export function placesEmail({ event, name, items, url }) {
  const one = items.length === 1 ? items[0] : null;
  const kind = (i) => (i.notice === "place" && i.status === "waiting" ? "waiting" : i.notice);
  const subjects = { place: "You have a place in", promoted: "A place opened in", moved: "A change to", cancelled: "Cancelled:", assigned: "On your schedule:", waiting: "Waiting list for" };
  return {
    subject: one ? `${subjects[kind(one)] || "An update to"} ${one.session.title}` : `Updates to your schedule at ${event.name}`,
    name,
    body: p(`Here's what's new on your schedule at ${event.name}.`) + list(items.map((i) => ({ session: i.session, news: WORDS[kind(i)] || "" }))),
    cta: { url, label: "See your schedule" },
    footer: `You're receiving this because these sessions are on your schedule at ${event.name}.`,
  };
}

export function reminderEmail({ event, name, items, day, url }) {
  return {
    subject: items.length === 1 ? `${day}: ${items[0].session.title}` : `Your ${items.length} sessions on ${day}`,
    name,
    body: p(`This is your schedule for ${day} at ${event.name}.`) + list(items),
    cta: { url, label: "See your schedule" },
    footer: `You're receiving this because these sessions are on your schedule at ${event.name}.`,
  };
}
