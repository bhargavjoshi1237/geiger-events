import { parseEventPatch } from "../control/event_fields.js";
import { localDay } from "../control/events.js";
import { samePlace } from "../events/place.js";
import { same } from "./edits.js";
import { refuse } from "./refuse.js";
import { clip, clockTime, longDate, realDate, sameZone, timeZone, weekday } from "./values.js";

// The event's own fields: name, format, when, where, size, organizer and summary.

const PLACE = ["venue", "address", "city"];
const NEARBY = ["nearbyParking", "nearbyTransit", "nearbyBike", "nearbyTaxi", "nearbyCharging", "nearbyHotels", "nearbyFood"];
const FIELDS = {
  name: { column: "name", label: "Name", word: "name" },
  type: { column: "type", label: "Format", word: "format" },
  date: { column: "event_date", label: "Date", word: "date" },
  time: { column: "event_time", label: "Time", word: "time" },
  timezone: { column: "timezone", label: "Time zone", word: "time zone" },
  venue: { column: "venue", label: "Venue", word: "place" },
  address: { column: "address", label: "Address", word: "place" },
  city: { column: "city", label: "City", word: "place" },
  capacity: { column: "capacity", label: "Capacity", word: "capacity" },
  organizer: { column: "organizer", label: "Organizer", word: "organizer" },
  summary: { column: "summary", label: "Summary", word: "summary" },
};

export function capacityText(value) {
  return Number(value) > 0 ? String(value) : "no limit";
}

function shown(key, value) {
  if (key === "capacity") return capacityText(value);
  if (!value) return "cleared";
  return key === "date" ? longDate(value) : clip(value, 120);
}

function titleFor(keys) {
  const words = [...new Set(keys.map((key) => FIELDS[key].word))];
  if (words.length > 3) return "Event details";
  const text = words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0];
  return text[0].toUpperCase() + text.slice(1);
}

function parse(row, input) {
  const body = { ...input };
  if (body.date && !realDate(body.date)) throw refuse("date must be a real date such as 2027-05-05.");
  if ("time" in body) body.time = clockTime("time", body.time);
  // One zone can have two names. The stored one stays when they mean the same.
  if ("timezone" in body) body.timezone = sameZone(row.timezone, timeZone(body.timezone)) ? row.timezone : timeZone(body.timezone);
  return parseEventPatch(body).row;
}

export function planBasics(row, input, { now = new Date() } = {}) {
  if (!Object.keys(input).length) throw refuse(`Say what to change. This takes: ${Object.keys(FIELDS).join(", ")}.`);
  const next = parse(row, input);
  const keys = Object.keys(FIELDS).filter((key) => FIELDS[key].column in next && !same(row[FIELDS[key].column] ?? "", next[FIELDS[key].column] ?? ""));
  if (!keys.length) return { target: "basics", title: "Event details", section: "basics", lines: [], edits: [] };

  const edits = keys.map((key) => ({ path: ["columns", FIELDS[key].column], value: next[FIELDS[key].column] }));
  const notes = [];
  // Tidying how the address is written, or naming its town, doesn't move the event.
  const sameSpot = !keys.includes("venue") && samePlace([row.address, row.city].join(", "), [next.address ?? row.address, next.city].filter(Boolean).join(", "));
  const moved = !sameSpot && keys.some((key) => PLACE.includes(key));
  if (moved) {
    // The saved venue, map pin, photo and nearby places belong to the old address. The page finds the new one from the text.
    edits.push({ path: ["columns", "venue_id"], value: null });
    const map = row.metadata?.map || {};
    for (const key of ["coords", "photo"]) if (map[key]) edits.push({ path: ["metadata", "map", key], value: null });
    for (const key of NEARBY) if (map[key]?.length) edits.push({ path: ["metadata", "map", key], value: [] });
  }
  if (moved && !("timezone" in input)) notes.push(`The time zone is still ${row.timezone || "not set"}. If the place is somewhere else, change timezone too.`);
  if (next.event_date && keys.includes("date")) {
    notes.push(`That is a ${weekday(next.event_date)}.`);
    if (next.event_date < localDay(now, next.timezone ?? row.timezone)) notes.push("It's in the past, so check the year with the person.");
    if (row.metadata?.location?.ends) notes.push(`The end time is still ${row.metadata.location.ends}. It's "ends" in event.location.`);
  }
  const whenAndWhere = keys.every((key) => [...PLACE, "date", "time", "timezone"].includes(key));
  return {
    target: "basics",
    title: titleFor(keys),
    section: whenAndWhere ? "location" : keys.every((key) => key === "capacity") ? "rsvp" : "basics",
    lines: keys.map((key) => ({ text: `${FIELDS[key].label}: ${shown(key, next[FIELDS[key].column])}` })),
    notes,
    edits,
  };
}
