// iCalendar files for events: one event's "add to calendar" download, or a project's public feed.

import { eventEnd } from "../guest_emails/alerts.js";
import { eventStart } from "../push/server/time.js";

const esc = (v) => String(v || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const stamp = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
const day = (date, add = 0) => new Date(Date.parse(`${date}T00:00:00Z`) + add * 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");

// Lines may hold 75 bytes; longer ones continue on the next line after a space.
function fold(line) {
  const out = [];
  let part = "";
  for (const ch of line) {
    if (Buffer.byteLength(part + ch) > 73) {
      out.push(part);
      part = "";
    }
    part += ch;
  }
  return [...out, part].join("\r\n ");
}

function entry(row, url) {
  const { start, hasTime } = eventStart(row);
  if (!start) return [];
  const end = hasTime && row.metadata?.endTime ? eventEnd(row) : null;
  const last = row.metadata?.endDate || row.event_date;
  const place = row.type === "Online" ? "Online" : [row.venue, row.address, row.city].filter(Boolean).join(", ");
  return [
    "BEGIN:VEVENT",
    `UID:event-${row.id}@geiger-events`,
    `DTSTAMP:${stamp(new Date())}`,
    // Without a time it's an all-day entry; its end is the day after the last one.
    ...(hasTime ? [`DTSTART:${stamp(start)}`, end && end > start ? `DTEND:${stamp(end)}` : ""] : [`DTSTART;VALUE=DATE:${day(row.event_date)}`, `DTEND;VALUE=DATE:${day(last, 1)}`]),
    `SUMMARY:${esc(row.name || "Event")}`,
    place ? `LOCATION:${esc(place)}` : "",
    `DESCRIPTION:${esc([row.summary, url].filter(Boolean).join("\n\n"))}`,
    `URL:${url}`,
    `STATUS:${row.status === "Cancelled" ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT",
  ];
}

// `rows` are event rows as public_event returns them; `urlOf` gives each one's page.
export function eventCalendar(rows, { name = "", urlOf }) {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Geiger Events//Events//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    name ? `X-WR-CALNAME:${esc(name)}` : "",
    ...rows.flatMap((row) => entry(row, urlOf(row.id))),
    "END:VCALENDAR",
  ];
  return `${lines.filter(Boolean).map(fold).join("\r\n")}\r\n`;
}

export function calendarResponse(body, filename) {
  return new Response(body, {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `inline; filename="${filename}"`, "Cache-Control": "public, max-age=300" },
  });
}
