// When an event starts, ends and opens its doors, and how a page writes that. Pure; times are read in the event's own zone.

import { DATE_RE, dateToWall, hmToMinutes, plainGmt, safeZone, wallToDate } from "../meetings/time.js";
import { parseEventTime } from "../push/server/time.js";

export const DEFAULT_TIME_SETTINGS = { format: "24h", localTz: true, showLabel: true };

export const timeSettings = (event) => ({ ...DEFAULT_TIME_SETTINGS, ...(event?.timezoneSettings && typeof event.timezoneSettings === "object" ? event.timezoneSettings : {}) });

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
  if (!day && minutes !== null && start !== null && minutes <= start) endDay = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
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
  const doors = parseEventTime(event.location?.doorsOpen);
  return {
    start: wallToDate(date, minutes ?? 0, zone),
    end: end ? wallToDate(end.date, end.minutes ?? 24 * 60 - 1, zone) : null,
    doors: doors !== null && minutes !== null && doors < minutes ? wallToDate(date, doors, zone) : null,
    hasTime: minutes !== null,
  };
}

export function formatDay(iso, locale = "en-US", options = { month: "short", day: "numeric", year: "numeric" }) {
  if (!DATE_RE.test(String(iso || ""))) return "";
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

const clock = (at, zone, format, locale) =>
  new Intl.DateTimeFormat(format === "12h" ? (/^en/.test(locale) ? locale : "en-US") : locale, format === "12h" ? { hour: "numeric", minute: "2-digit", hour12: true, timeZone: zone } : { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone })
    .format(at).replace(/\u202f/g, " ");

export function zoneLabel(zone, at, locale = "en-US") {
  try {
    const parts = new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: "short" }).formatToParts(at);
    return plainGmt(parts.find((p) => p.type === "timeZoneName")?.value);
  } catch {
    return "";
  }
}

// What a page writes. `visitorZone` is the reader's own zone, known only in the browser.
export function eventWhen(event, { locale = "en-US", visitorZone = "" } = {}) {
  const empty = { date: "", weekday: "", time: "", range: "", zone: "", ends: "", doors: "", local: "", line: "" };
  const { start, end, doors, hasTime } = eventInstants(event);
  if (!start) return empty;
  const { format, showLabel, localTz } = timeSettings(event);
  const zone = safeZone(event.timezone);
  const day = String(event.date).slice(0, 10);
  const date = formatDay(day, locale);
  const label = hasTime && showLabel && event.timezone ? zoneLabel(zone, start, locale) : "";
  const time = hasTime ? clock(start, zone, format, locale) : String(event.time || "");
  const wall = eventEndWall(event);
  const endTime = wall?.minutes != null ? clock(end, zone, format, locale) : "";
  const sameDay = wall && wall.date === day;
  const endDay = wall && !sameDay ? formatDay(wall.date, locale) : "";
  // A party that runs past midnight still reads as one evening.
  const overnight = Boolean(endTime && !sameDay && end - start < 18 * 3_600_000);
  const ends = sameDay || overnight ? endTime : [endDay, endTime].filter(Boolean).join(", ");
  const range = time ? [time, ends && (sameDay || overnight) ? ` – ${ends}` : "", label ? ` ${label}` : ""].join("") : "";
  let local = "";
  if (hasTime && localTz && visitorZone && ["Online", "Hybrid"].includes(event.type) && zoneDiffers(visitorZone, zone, start)) {
    const there = dateToWall(start, visitorZone);
    local = [there.date === day ? "" : formatDay(there.date, locale, { weekday: "short", month: "short", day: "numeric" }), clock(start, visitorZone, format, locale)].filter(Boolean).join(", ");
  }
  return {
    date: endDay && !overnight ? `${date} – ${endDay}` : date,
    weekday: formatDay(day, locale, { weekday: "short" }),
    time, range, zone: label, ends, local,
    doors: doors ? clock(doors, zone, format, locale) : "",
    line: [endDay && !overnight ? `${date} – ${endDay}` : date, range].filter(Boolean).join(" · "),
  };
}

function zoneDiffers(a, b, at) {
  const x = dateToWall(at, a);
  const y = dateToWall(at, b);
  return Boolean(x && y) && (x.date !== y.date || x.minutes !== y.minutes);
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

// The page already worked it out for the visitor; anything else gets the event's own words.
export const whenOf = (event) => event?.when || eventWhen(event);
