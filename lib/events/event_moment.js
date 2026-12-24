import { wallToDate, safeZone } from "../meetings/time.js";
import { parseEventTime } from "../push/server/time.js";

// Instants an organiser typed without a zone, read in the event's own time zone. Pure.

const LOCAL = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?/;
const ZONED = /(Z|[+-]\d{2}:?\d{2})$/i;

// "2026-12-30T10:00" in the event's zone; a value that carries its own offset keeps it. Null when it isn't a date.
export function eventMoment(value, timezone, { endOfDay = false } = {}) {
  const text = String(value || "").trim();
  if (!text) return null;
  if (ZONED.test(text) && text.includes("T")) {
    const at = new Date(text);
    return Number.isNaN(at.getTime()) ? null : at;
  }
  const m = LOCAL.exec(text);
  if (!m) return null;
  const minutes = m[2] == null ? (endOfDay ? 24 * 60 - 1 : 0) : Number(m[2]) * 60 + Number(m[3]);
  return wallToDate(m[1], minutes, safeZone(timezone));
}

// When the event starts; a date without a time counts from midnight.
export function eventStartsAt(event) {
  if (!event?.date) return null;
  return wallToDate(String(event.date).slice(0, 10), parseEventTime(event.time) ?? 0, safeZone(event.timezone));
}
