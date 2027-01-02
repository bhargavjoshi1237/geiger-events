// When an event starts, ends and opens its doors, and how the page writes that. Times are read in the event's own zone.
// Settings nobody chose leave a time as it was typed.

import { DATE_RE, dateToWall, hmToMinutes, minutesToHm, plainGmt, safeZone, wallToDate } from "../meetings/time.js";
import { parseEventTime } from "../push/server/time.js";
import { pageText } from "./page_text.js";

const DAY_MS = 86_400_000;

export const DATE_STYLES = [
  { key: "short", label: "Jan 5, 2027" },
  { key: "long", label: "January 5, 2027" },
  { key: "day-first", label: "5 January 2027" },
  { key: "weekday", label: "Tuesday, January 5, 2027" },
];

export const DEFAULT_TIME_SETTINGS = { format: "", dateStyle: "", showTime: true, showEnds: true, showDoors: true, localTz: true, showLabel: true };

export const timeSettings = (event) => ({ ...DEFAULT_TIME_SETTINGS, ...(event?.timezoneSettings && typeof event.timezoneSettings === "object" ? event.timezoneSettings : {}) });

const isEnglish = (locale) => !locale || /^en\b/i.test(locale);
// English pages write dates the American way, whichever English the event is set to.
export const pageLocale = (event) => (isEnglish(event?.locale) ? "en-US" : event.locale);
export const readsEnglish = (event) => isEnglish(event?.locale);

// "18:30" as 6:30 PM or 18:30. A time written in words stays as it is, and so does any other until someone picked a clock.
export function clockTime(value, format) {
  const raw = String(value || "").trim();
  const at = /^\d{1,2}(:\d{2}|\s*[ap]m)/i.test(raw) ? parseEventTime(raw) : null;
  if (at === null || !["12h", "24h"].includes(format)) return raw;
  const [h, m] = [Math.floor(at / 60), String(at % 60).padStart(2, "0")];
  return format === "24h" ? `${String(h).padStart(2, "0")}:${m}` : `${h % 12 || 12}:${m} ${h < 12 ? "AM" : "PM"}`;
}

// The event's sessions, each knowing the clock its time is written on.
export const sessionsOf = (event) => (Array.isArray(event?.schedule) ? event.schedule : []).map((slot) => (slot && timeSettings(event).format === "24h" ? { ...slot, clock: "24h" } : slot));

// The end as the organizer set it: { date, minutes }, minutes null for "some time that day". Null when no end is set.
export function eventEndWall(event) {
  const date = String(event?.date || "").slice(0, 10);
  if (!DATE_RE.test(date)) return null;
  const raw = String(event?.location?.ends || "").trim();
  const [a, b] = raw.split("T");
  const day = DATE_RE.test(a) ? a : DATE_RE.test(String(event?.endDate || "")) ? event.endDate : "";
  const minutes = parseEventTime(b || (DATE_RE.test(a) ? "" : a) || event?.endTime || "");
  if (!day && minutes === null) return null;
  const start = parseEventTime(event?.time);
  let endDay = day || date;
  // "Starts 22:00, ends 02:00" without a date means the night after.
  if (!day && minutes !== null && start !== null && minutes <= start) endDay = new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
  if (endDay < date || (endDay === date && minutes !== null && start !== null && minutes <= start)) return null;
  return { date: endDay, minutes };
}

// The instants behind the page: { start, end, doors, hasTime }. `end` is the last minute of its day when only a day is set.
export function eventInstants(event) {
  const date = String(event?.date || "").slice(0, 10);
  if (!DATE_RE.test(date)) return { start: null, end: null, doors: null, hasTime: false };
  const zone = safeZone(event.timezone);
  const minutes = parseEventTime(event.time);
  const end = eventEndWall(event);
  const doors = doorsOf(event);
  return {
    start: wallToDate(date, minutes ?? 0, zone),
    end: end ? wallToDate(end.date, end.minutes ?? 24 * 60 - 1, zone) : null,
    doors: doors === null ? null : wallToDate(date, doors, zone),
    hasTime: minutes !== null,
  };
}

// When the doors open, in minutes after midnight; only a time before the start says anything.
function doorsOf(event) {
  const start = parseEventTime(event?.time);
  const doors = parseEventTime(event?.location?.doorsOpen);
  return doors !== null && start !== null && doors < start ? doors : null;
}

export function formatDay(iso, locale = "en-US", options = { month: "short", day: "numeric", year: "numeric" }) {
  if (!DATE_RE.test(String(iso || ""))) return "";
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

function writeDate(iso, style, locale) {
  const long = { month: "long", day: "numeric", year: "numeric" };
  if (style === "day-first") return formatDay(iso, isEnglish(locale) ? "en-GB" : locale, long);
  if (style === "weekday") return formatDay(iso, locale, { weekday: "long", ...long });
  return formatDay(iso, locale, style === "long" ? long : undefined);
}

export function zoneLabel(zone, at, locale = "en-US") {
  try {
    const parts = new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: "short" }).formatToParts(at);
    return plainGmt(parts.find((p) => p.type === "timeZoneName")?.value);
  } catch {
    return "";
  }
}

function zoneDiffers(a, b, at) {
  const x = dateToWall(at, a);
  const y = dateToWall(at, b);
  return Boolean(x && y) && (x.date !== y.date || x.minutes !== y.minutes);
}

// People can join these from another time zone.
export const joinedFromAfar = (event) => ["Online", "Hybrid"].includes(event?.type);

// Everything a page writes about when it is. `visitorZone` is the reader's own zone, known only in the browser.
export function eventWhen(event, { locale = pageLocale(event), visitorZone = event?.visitorZone || "" } = {}) {
  const { format, dateStyle, showTime, showEnds, showDoors, showLabel, localTz } = timeSettings(event);
  const { start, end, hasTime } = eventInstants(event);
  const day = String(event?.date || "").slice(0, 10);
  const until = isEnglish(locale) ? " to " : " – ";
  // Times worked out here follow the clock the organizer typed on.
  const write = (minutes) => clockTime(minutesToHm(minutes), format || (/\d\s*[ap]\.?m/i.test(event?.time || "") ? "12h" : "24h"));

  const wall = showEnds === false ? null : eventEndWall(event);
  // A party that runs past midnight still reads as one evening.
  const overnight = Boolean(wall && wall.date !== day && wall.minutes !== null && hasTime && end - start < 18 * 3_600_000);
  const lastDay = wall && wall.date !== day && !overnight ? writeDate(wall.date, dateStyle, locale) : "";
  const first = writeDate(day, dateStyle, locale);
  const date = lastDay ? `${first}${until}${lastDay}` : first;

  const timed = showTime !== false;
  const time = timed ? clockTime(event?.time, format) : "";
  // Over several days the hours read as each day's, so an end earlier in the day than the start is left out.
  const closes = wall && wall.minutes !== null && hasTime && (!lastDay || wall.minutes > parseEventTime(event.time));
  const ends = timed && closes ? write(wall.minutes) : "";
  const range = time && ends ? `${time}${until}${ends}` : time;
  const zone = timed && hasTime && showLabel !== false && event.timezone ? zoneLabel(safeZone(event.timezone), start, locale) : "";
  const opening = timed && showDoors !== false ? doorsOf(event) : null;
  const doors = opening === null ? "" : write(opening);

  let local = "";
  if (timed && hasTime && localTz && visitorZone && joinedFromAfar(event) && zoneDiffers(visitorZone, safeZone(event.timezone), start)) {
    const there = dateToWall(start, visitorZone);
    local = [there.date === day ? "" : formatDay(there.date, locale, { weekday: "short", month: "short", day: "numeric" }), write(there.minutes)].filter(Boolean).join(", ");
  }

  const doorsLine = doors && pageText({ locale }, "Doors open {time}", { time: doors });
  return {
    date, lastDay, time, ends, range, zone, doors, doorsLine, local,
    // Left out when the date already says it.
    weekday: dateStyle === "weekday" ? "" : formatDay(day, locale, { weekday: "short" }),
    line: date && [date, [range, zone].filter(Boolean).join(" "), doorsLine].filter(Boolean).join(" · "),
  };
}

// The day or days it is on. `weekday` puts a short day in front, where the style doesn't already say it.
export function eventDate(event, { weekday = false } = {}) {
  const when = eventWhen(event);
  return weekday && when.weekday && !when.lastDay ? `${when.weekday}, ${when.date}` : when.date;
}

// From when to when, and when the doors open if that is earlier. `zone` adds the time zone.
export function eventTime(event, { zone = false } = {}) {
  const when = eventWhen(event);
  return [[when.range, zone && when.zone].filter(Boolean).join(" "), when.doorsLine].filter(Boolean).join(" · ");
}

// The date and time in one line. The zone is named where people can join from another one.
export function whenLine(event) {
  const date = eventDate(event);
  return date ? [date, eventTime(event, { zone: joinedFromAfar(event) })].filter(Boolean).join(" · ") : pageText(event, "Date to be announced");
}

// "Doors 18:00" and the like must be a real earlier time; anything else is refused where it's typed.
export function scheduleProblem({ date, time, location }) {
  const start = parseEventTime(time);
  const doors = String(location?.doorsOpen || "").trim();
  if (doors && hmToMinutes(doors.slice(0, 5)) === null) return "Enter the door time as hours and minutes.";
  if (doors && start !== null && parseEventTime(doors) > start) return "Doors can't open after the event starts.";
  if (String(location?.ends || "").trim() && date && !eventEndWall({ date, time, location })) return "The end must be after the start.";
  return "";
}

// The same event as a table row, which keeps most of it in `metadata`.
export const eventOfRow = (row) => ({ ...(row?.metadata || {}), date: row?.event_date, time: row?.event_time, timezone: row?.timezone, type: row?.type });
