import { hmToMinutes, dateToWall, safeZone, wallToDate } from "../meetings/time.js";
import { addDays, daysBetween } from "./figures.js";

// When a scheduled report goes out and which days it covers. Weekly reports go out on Mondays, monthly ones on the 1st. Pure.

export const REPORT_TYPES = ["Sales", "Financial", "Attendance", "Engagement"];
export const FREQUENCIES = ["Daily", "Weekly", "Monthly"];
export const MAX_RECIPIENTS = 20;
export const DEFAULT_TIME = "08:00";
// A report that couldn't go out in this time is left to the next one.
export const LATE_MS = 36 * 3_600_000;

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
export const cleanRecipients = (list) =>
  [...new Set((Array.isArray(list) ? list : []).map((a) => String(a || "").trim().toLowerCase()).filter((a) => a.length <= 254 && EMAIL.test(a)))].slice(0, MAX_RECIPIENTS);

const monday = (day) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const first = (day) => `${day.slice(0, 7)}-01`;

// The day the report last went out on, on or before `day`.
const sendDay = (frequency, day) => (frequency === "Monthly" ? first(day) : frequency === "Weekly" ? monday(day) : day);

// The days covered by the report that goes out on `day`: full days only, up to the day before.
export function periodFor(frequency, day) {
  const to = addDays(day, -1);
  const from = frequency === "Monthly" ? first(to) : frequency === "Weekly" ? addDays(day, -7) : to;
  return { from, to, days: daysBetween(from, to) + 1 };
}

const minutesOf = (config) => hmToMinutes(config?.time) ?? hmToMinutes(DEFAULT_TIME);

// The latest moment this report should have gone out: { at, from, to, days }.
export function lastDue(config, zone, now = new Date()) {
  const tz = safeZone(zone);
  const today = dateToWall(now, tz).date;
  let day = sendDay(config?.frequency, today);
  let at = wallToDate(day, minutesOf(config), tz);
  if (at > now) {
    day = sendDay(config?.frequency, addDays(day, -1));
    at = wallToDate(day, minutesOf(config), tz);
  }
  return { at, ...periodFor(config?.frequency, day) };
}

export function nextDue(config, zone, now = new Date()) {
  const tz = safeZone(zone);
  let day = dateToWall(now, tz).date;
  for (let i = 0; i < 40; i += 1, day = addDays(day, 1)) {
    const at = wallToDate(day, minutesOf(config), tz);
    if (sendDay(config?.frequency, day) === day && at > now) return at;
  }
  return null;
}

// Whether a report should be put in line now, and for which days. Never for a moment before it was last saved, nor one long gone.
export function reportToSend(record, zone, now = new Date()) {
  if (record.status !== "Active" || !record.saved_by || !cleanRecipients(record.config?.recipients).length) return null;
  const due = lastDue(record.config, zone, now);
  if (now - due.at > LATE_MS || due.at < new Date(record.saved_at)) return null;
  return due;
}
