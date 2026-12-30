import { DATE_RE, dateToWall, fmtTime, safeZone, tzAbbrev } from "../../meetings/time.js";
import { placeOf } from "../reuse/places.js";

// How versions and their schedules are told to people.

// "Dec 30, 2026, 9:00 AM GMT" on the event's own clock. `zone: false` leaves the zone out.
export function when(value, timezone, { zone = true } = {}) {
  const at = new Date(value);
  if (!value || Number.isNaN(at.getTime())) return "";
  const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: safeZone(timezone) }).format(at);
  return `${day}, ${fmtTime(at, timezone)}${zone ? ` ${tzAbbrev(timezone, at)}` : ""}`;
}

const WHAT = {
  // Nobody's name is on the state from before the first change.
  edit: (version) => (version.createdBy ? "Edited" : "Kept automatically"),
  ai: () => "Changed with AI",
  prepared: () => "Saved without going live",
  restored: (version) => (version.fromNumber ? `Version ${version.fromNumber} made live` : "Made live"),
  scheduled: (version) => (version.fromNumber ? `Version ${version.fromNumber} went live on schedule` : "Went back after a scheduled version"),
};

export const whatHappened = (version) => (WHAT[version.source] || WHAT.edit)(version);

export const titleOf = ({ number, name }) => name || `Version ${number}`;

// Versions a person put aside, against the ones kept along the way.
export const isKept = (version) => version.source === "prepared" || Boolean(version.name);

// The version the live event is the same as: the newest that was live, else one that was put aside.
export function liveVersion({ mark, versions }) {
  const alike = versions.filter((version) => version.mark === mark);
  return (alike.find((version) => version.source !== "prepared") || alike[0])?.id ?? null;
}

const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0]);
const COLUMN_WORDS = { event_date: "Date", event_time: "Time", venue_id: "Venue", cover_url: "Cover image", timezone: "Time zone", type: "Format" };
const placeName = (key) => COLUMN_WORDS[key] || placeOf(key)[0];

// One schedule in lines: what it will do or did, then anything that didn't go as set.
export function scheduleWords(schedule, timezone) {
  const at = (value) => when(value, timezone);
  const { state, startsAt, endsAt, startedAt, endedAt, reason, notes } = schedule;
  const [replaced, kept] = [notes?.replaced, notes?.kept].map((keys) => [...new Set((keys || []).map(placeName))]);
  const lines = [];
  if (state === "waiting") {
    lines.push(`Goes live ${at(startsAt)}`, endsAt ? `Goes back ${at(endsAt)}` : "Stays live after that");
  } else if (state === "live") {
    lines.push(`Live since ${at(startedAt || startsAt)}`, `Goes back ${at(endsAt)}`);
  } else if (state === "refused") {
    lines.push(startedAt ? `Couldn't go back ${at(endsAt)}` : `Couldn't go live ${at(startsAt)}`);
  } else {
    lines.push(endedAt && endsAt ? `Went back ${at(endedAt)}` : `Went live ${at(startedAt || startsAt)}`);
  }
  if (reason) lines.push(reason);
  if (replaced.length) lines.push(`Changed by hand before it went live, and replaced by this version: ${list(replaced)}.`);
  if (kept.length) lines.push(`Changed by hand in the meantime and left as it is: ${list(kept)}.`);
  if (notes?.soldOut?.length) lines.push(`People already hold ${list(notes.soldOut)}, so it stays on the event as sold out.`);
  return lines;
}

// What the schedule form is missing, by field, or null when it can go. Times are "YYYY-MM-DD" and "HH:MM" on the event's clock.
export function scheduleProblem({ startDate, startTime, back, endDate, endTime }, timezone, now = new Date()) {
  const clock = dateToWall(now, timezone);
  const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const passed = (date, time) => date < clock.date || (date === clock.date && minutes(time) <= clock.minutes);
  if (!DATE_RE.test(startDate || "")) return { field: "Go live on", message: "Pick the day it goes live." };
  if (!startTime) return { field: "Go live at", message: "Pick a time." };
  if (passed(startDate, startTime)) return { field: "Go live on", message: "Pick a time that hasn't passed yet." };
  if (!back) return null;
  if (!DATE_RE.test(endDate || "")) return { field: "Go back on", message: "Pick the day it goes back." };
  if (!endTime) return { field: "Go back at", message: "Pick a time." };
  if (`${endDate}T${endTime}` <= `${startDate}T${startTime}`) return { field: "Go back on", message: "It has to go back after it goes live." };
  return null;
}
