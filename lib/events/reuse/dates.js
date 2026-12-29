// Day arithmetic on the "YYYY-MM-DD" and "YYYY-MM-DDTHH:MM" strings events store; no time zones involved.
const DAY = 86_400_000;
const DATED = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

export const isDated = (value) => typeof value === "string" && DATED.test(value);

export function dayNumber(value) {
  const match = DATED.exec(String(value ?? ""));
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / DAY : null;
}

// Whole days between two dates, or null when either is missing.
export function dayGap(from, to) {
  const a = dayNumber(from);
  const b = dayNumber(to);
  return a === null || b === null ? null : b - a;
}

// The same clock time, `gap` days later; without a gap there is nowhere to move it, so it is cleared.
export function moveDate(value, gap) {
  if (gap === null) return "";
  const day = new Date((dayNumber(value) + gap) * DAY).toISOString().slice(0, 10);
  return day + value.slice(10);
}

// "May 12, 2026" or "May 12, 2026, 19:00".
export function showDate(value) {
  const day = dayNumber(value);
  if (day === null) return "";
  const date = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(day * DAY));
  const time = value.slice(11, 16);
  return /^\d{2}:\d{2}$/.test(time) ? `${date}, ${time}` : date;
}
