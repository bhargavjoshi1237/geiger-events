import { eventTimezoneLabel, eventWeekday } from "./schedule.js";

// How the event page writes its date and times. Settings nobody chose leave them as they always were.

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const DATE_STYLES = [
  { key: "short", label: "Jan 5, 2027" },
  { key: "long", label: "January 5, 2027" },
  { key: "day-first", label: "5 January 2027" },
  { key: "weekday", label: "Tuesday, January 5, 2027" },
];

const settingsOf = (event) => (event?.timezoneSettings && typeof event.timezoneSettings === "object" ? event.timezoneSettings : {});

function writeDate(date, style) {
  const [y, m, d] = String(date || "").split("-").map(Number);
  if (!y || !m || !d || m > 12) return "";
  const month = MONTHS[m - 1];
  if (style === "day-first") return `${d} ${month} ${y}`;
  if (style === "long") return `${month} ${d}, ${y}`;
  if (style === "weekday") return `${eventWeekday({ date }, { long: true })}, ${month} ${d}, ${y}`;
  return `${month.slice(0, 3)} ${d}, ${y}`;
}

const minutes = (value) => {
  const [, h, m] = /^(\d{1,2}):(\d{2})/.exec(String(value || "").trim()) || [];
  return h === undefined || Number(h) > 23 || Number(m) > 59 ? null : Number(h) * 60 + Number(m);
};

// "18:30" as 6:30 PM or 18:30. A time written in words stays as it is, and so does any other until someone picked a clock.
export function clockTime(value, format) {
  const raw = String(value || "").trim();
  const at = minutes(raw);
  if (at === null || !["12h", "24h"].includes(format)) return raw;
  const [h, m] = [Math.floor(at / 60), String(at % 60).padStart(2, "0")];
  return format === "24h" ? `${String(h).padStart(2, "0")}:${m}` : `${h % 12 || 12}:${m} ${h < 12 ? "AM" : "PM"}`;
}

// The event's sessions, each knowing the clock its time is written on.
export const sessionsOf = (event) => (Array.isArray(event?.schedule) ? event.schedule : []).map((slot) => (slot && settingsOf(event).format === "24h" ? { ...slot, clock: "24h" } : slot));

// The end is kept as "2027-01-05T22:00", and either half can be missing.
function endOf(event) {
  const [date, time = ""] = String(event?.location?.ends || "").split("T");
  return /^\d{4}-/.test(date) ? { date, time } : { date: "", time: time || date };
}

// The day or days it is on. `weekday` puts a short day in front, where the style doesn't already say it.
export function eventDate(event, { weekday = false } = {}) {
  const { dateStyle } = settingsOf(event);
  const first = writeDate(event?.date, dateStyle);
  if (!first) return "";
  const { date } = endOf(event);
  if (date > event.date && settingsOf(event).showEnds !== false) return `${first} to ${writeDate(date, dateStyle)}`;
  return weekday && dateStyle !== "weekday" ? `${eventWeekday(event)}, ${first}` : first;
}

// From when to when, and when the doors open if that is earlier. `zone` adds the time zone.
export function eventTime(event, { zone = false } = {}) {
  const { format, showTime, showEnds, showDoors, showLabel } = settingsOf(event);
  const start = minutes(event?.time);
  if (!event?.time || showTime === false) return "";
  const { time: ends } = endOf(event);
  const doors = minutes(event.location?.doorsOpen);
  const hours = [clockTime(event.time, format), showEnds !== false && minutes(ends) !== null && clockTime(ends, format)].filter(Boolean).join(" to ");
  return [
    [hours, zone && showLabel !== false && eventTimezoneLabel(event)].filter(Boolean).join(" "),
    showDoors !== false && doors !== null && start !== null && doors < start && `Doors ${clockTime(event.location.doorsOpen, format)}`,
  ].filter(Boolean).join(" · ");
}

export const eventWhen = (event) => [eventDate(event), eventTime(event)].filter(Boolean).join(" · ") || "Date to be announced";
