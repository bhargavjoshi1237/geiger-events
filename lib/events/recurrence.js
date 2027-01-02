// Which dates a repeating event or series falls on, and what each copy looks like. Pure; every date is a plain calendar day,
// so a 7 pm event stays at 7 pm when the clocks change.

import { DATE_RE, dateToWall, safeZone, wallToDate } from "../meetings/time.js";

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const AHEAD_OPTIONS = [30, 90, 180, 365];
export const MAX_OCCURRENCES = 366;
const DAY = 86_400_000;
const FREQS = ["daily", "weekly", "monthly"];

// Settings a copy must not inherit: the original's sales counters, its custom link, its own repeat rule and its draft history.
export const NOT_COPIED = ["ticketSold", "slotsSold", "releaseSoldOutAt", "url", "recurring", "occurrence", "draftCheck", "firstPublished"];

const clamp = (value, min, max, fallback) => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const toUtc = (iso) => Date.parse(`${iso}T00:00:00Z`);
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, days) => fromUtc(toUtc(iso) + days * DAY);
export const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / DAY);
const weekday = (iso) => (new Date(toUtc(iso)).getUTCDay() + 6) % 7;

// The same day `months` later; the 31st becomes the last day of a shorter month, and returns to the 31st after it.
export function addMonths(iso, months) {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return fromUtc(Date.UTC(y, m - 1 + months, Math.min(d, last)));
}

// "The 2nd Tuesday" or "the last Friday" of the month `months` later.
function sameWeekdayOfMonth(iso, months) {
  const day = Number(iso.slice(8));
  const nth = Math.ceil(day / 7);
  const wanted = weekday(iso);
  const [y, m] = iso.split("-").map(Number);
  const first = fromUtc(Date.UTC(y, m - 1 + months, 1));
  const hit = addDays(first, ((wanted - weekday(first) + 7) % 7) + (nth - 1) * 7);
  // A 5th weekday that a month doesn't have becomes its last one.
  return hit.slice(0, 7) === first.slice(0, 7) ? hit : addDays(hit, -7);
}

export function normalizeRule(raw) {
  const rule = raw && typeof raw === "object" ? raw : {};
  return {
    active: rule.active === true,
    publish: rule.publish === true,
    freq: FREQS.includes(rule.freq) ? rule.freq : "weekly",
    interval: clamp(rule.interval, 1, 99, 1),
    days: DAYS.filter((d) => Array.isArray(rule.days) && rule.days.includes(d)),
    monthlyOn: rule.monthlyOn === "weekday" ? "weekday" : "date",
    ends: ["after", "on", "never"].includes(rule.ends) ? rule.ends : "after",
    count: clamp(rule.count, 1, MAX_OCCURRENCES, 8),
    until: DATE_RE.test(String(rule.until || "")) ? rule.until : "",
    aheadDays: AHEAD_OPTIONS.includes(Number(rule.aheadDays)) ? Number(rule.aheadDays) : 90,
  };
}

function* everyDate(rule, start) {
  if (rule.freq === "daily") {
    for (let i = 0; ; i += 1) yield addDays(start, i * rule.interval);
  } else if (rule.freq === "monthly") {
    for (let i = 0; ; i += 1) yield rule.monthlyOn === "weekday" ? sameWeekdayOfMonth(start, i * rule.interval) : addMonths(start, i * rule.interval);
  } else {
    const monday = addDays(start, -weekday(start));
    const days = rule.days.length ? rule.days.map((d) => DAYS.indexOf(d)) : [weekday(start)];
    yield start;
    for (let week = 0; ; week += 1) {
      for (const d of days) {
        const date = addDays(monday, week * 7 * rule.interval + d);
        if (date > start) yield date;
      }
    }
  }
}

// Every date up to `to`, the first being `start` itself. A rule that ends "after 8" counts the first one.
export function occurrenceDates(raw, start, { from = start, to }) {
  if (!DATE_RE.test(String(start || "")) || !DATE_RE.test(String(to || ""))) return [];
  const rule = normalizeRule(raw);
  if (rule.ends === "on" && !rule.until) return [];
  const out = [];
  let n = 0;
  for (const date of everyDate(rule, start)) {
    n += 1;
    if (date > to || n > MAX_OCCURRENCES * 4 || (rule.ends === "after" && n > rule.count) || (rule.ends === "on" && date > rule.until)) break;
    if (date >= from) out.push(date);
    if (out.length >= MAX_OCCURRENCES) break;
  }
  return out;
}

// The dates to create now: from today where the event is, as far ahead as the rule says, leaving out ones that exist.
export function datesToCreate(rule, start, { timezone, now = new Date(), taken = [] }) {
  const today = dateToWall(now, safeZone(timezone)).date;
  const have = new Set(taken);
  return occurrenceDates(rule, start, { from: today > start ? today : start, to: addDays(today, normalizeRule(rule).aheadDays) }).filter((d) => !have.has(d));
}

const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL = /^(\d{4}-\d{2}-\d{2})([T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
// Records of things that happened, not plans for the event.
const HISTORY = /^(created|updated|sent|posted|uploaded|approved|emailed|last\w*|added)At$/;

// Moves every date in the event's settings along with it: sale windows, deadlines, schedule days. An instant keeps its clock time.
// `stays` can hold a date back, such as one that has already passed.
export function shiftDates(value, days, timezone, key = "", stays = null) {
  if (typeof value === "string") {
    if (HISTORY.test(key) || stays?.(value)) return value;
    if (DAY_ONLY.test(value)) return addDays(value, days);
    const local = LOCAL.exec(value);
    if (local) return addDays(local[1], days) + local[2];
    if (INSTANT.test(value)) {
      const wall = dateToWall(value, timezone);
      return wall ? wallToDate(addDays(wall.date, days), wall.minutes, timezone).toISOString() : value;
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => shiftDates(item, days, timezone, key, stays));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shiftDates(v, days, timezone, k, stays)]));
  return value;
}

const OPEN = ["Published", "On Sale", "Scheduled"];

// A new event row for one date, copied from `source` (an events row). Nothing sold or answered comes along.
export function occurrenceRow(source, date, { id, sourceId, seriesId = source.series_id ?? null, publish = false, createdBy = source.created_by ?? null }) {
  const days = source.event_date ? daysBetween(source.event_date, date) : 0;
  const kept = Object.fromEntries(Object.entries(source.metadata || {}).filter(([key]) => !NOT_COPIED.includes(key)));
  const live = publish && OPEN.includes(source.status);
  return {
    id,
    name: source.name,
    status: live ? source.status : "Draft",
    type: source.type,
    event_date: date,
    event_time: source.event_time,
    venue: source.venue,
    venue_id: source.venue_id ?? null,
    address: source.address,
    city: source.city,
    timezone: source.timezone,
    capacity: source.capacity,
    visibility: source.visibility,
    organizer: source.organizer,
    summary: source.summary,
    cover_url: source.cover_url,
    gallery: source.gallery ?? [],
    is_listable: live && source.is_listable === true,
    project_id: source.project_id,
    series_id: seriesId,
    created_by: createdBy,
    metadata: { ...shiftDates(kept, days, safeZone(source.timezone)), occurrence: { sourceId, date } },
  };
}

const NAMES = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };
const UNIT = { daily: "day", weekly: "week", monthly: "month" };
const ORDINAL = ["", "first", "second", "third", "fourth", "last"];

// "Every 2 weeks on Tuesday and Thursday, 8 times".
export function describeRule(raw, start) {
  const rule = normalizeRule(raw);
  const every = rule.interval > 1 ? `Every ${rule.interval} ${UNIT[rule.freq]}s` : `Every ${UNIT[rule.freq]}`;
  let on = "";
  if (rule.freq === "weekly" && rule.days.length) on = ` on ${rule.days.map((d) => NAMES[d]).join(", ").replace(/, ([^,]*)$/, " and $1")}`;
  if (rule.freq === "monthly" && DATE_RE.test(String(start || ""))) {
    on = rule.monthlyOn === "weekday" ? ` on the ${ORDINAL[Math.ceil(Number(start.slice(8)) / 7)]} ${NAMES[DAYS[weekday(start)]]}` : ` on day ${Number(start.slice(8))}`;
  }
  const end = rule.ends === "after" ? `, ${rule.count} ${rule.count === 1 ? "time" : "times"}` : rule.ends === "on" ? (rule.until ? `, until ${rule.until}` : "") : ", with no end date";
  return every + on + end;
}

const CADENCE = { Weekly: { freq: "weekly", interval: 1 }, Monthly: { freq: "monthly", interval: 1 }, Quarterly: { freq: "monthly", interval: 3 } };

// A series' cadence and settings as the same kind of rule. "Custom" keeps the frequency saved with it.
export function seriesRule(cadence, recurrence = {}) {
  return normalizeRule({ ends: "after", ...recurrence, ...(CADENCE[cadence] || {}), days: [] });
}
