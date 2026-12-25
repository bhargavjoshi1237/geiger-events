// A guest's own schedule as a calendar file. Pure.

const esc = (v) => String(v || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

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

export function scheduleCalendar(view, { eventName, venue = "", url }) {
  const entries = view.filter((s) => s.mine === "going" && s.startsAt).flatMap((s) => [
    "BEGIN:VEVENT",
    `UID:session-${s.id}@geiger-events`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(s.startsAt)}`,
    `DTEND:${stamp(s.endsAt)}`,
    `SUMMARY:${esc(s.title)}`,
    `LOCATION:${esc([s.room, venue].filter(Boolean).join(", "))}`,
    `DESCRIPTION:${esc([eventName, s.speakers.map((p) => p.name).join(", ") || s.speakerText, s.description].filter(Boolean).join("\n\n"))}`,
    `URL:${url}`,
    "END:VEVENT",
  ]);
  return calendarFile(eventName, entries);
}

function calendarFile(name, entries) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Geiger Events//Agenda//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${esc(name)}`, ...entries, "END:VCALENDAR"];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

// One webinar. The same UID every time, so a file downloaded after a change replaces the old entry.
export function webinarCalendar({ id, name, startsAt, endsAt, eventName = "", description = "", url }) {
  return calendarFile(name, [
    "BEGIN:VEVENT",
    `UID:webinar-${id}@geiger-events`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(startsAt)}`,
    `DTEND:${stamp(endsAt)}`,
    `SUMMARY:${esc(name)}`,
    "LOCATION:Online",
    `DESCRIPTION:${esc([eventName, description, `Join here: ${url}`].filter(Boolean).join("\n\n"))}`,
    `URL:${url}`,
    "END:VEVENT",
  ]);
}
