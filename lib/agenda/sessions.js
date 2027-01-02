
export function toMinutes(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

export function toTimeValue(mins) {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.round(mins)));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(
    clamped % 60,
  ).padStart(2, "0")}`;
}

export function minutesToLabel(mins) {
  const h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export const sessionStart = (s) => toMinutes(s?.config?.startTime);
export const sessionEnd = (s) => toMinutes(s?.config?.endTime);

export function sessionDuration(s, fallback = 60) {
  const start = sessionStart(s);
  const end = sessionEnd(s);
  if (start == null) return fallback;
  if (end == null || end <= start) return fallback;
  return end - start;
}

const field = (s, key) => String(s?.config?.[key] || "").trim();

// What a session's day is told apart by: its date when it has one, otherwise the label someone typed.
export const sessionDay = (s) => field(s, "date") || field(s, "day");

const plainDay = (date) => {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  return at && !Number.isNaN(at.getTime()) ? at.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "";
};
export const dayLabelFor = (date) => plainDay(String(date || ""));

export function sessionsForDay(sessions, day) {
  const list = (sessions || []).filter((s) => (day ? field(s, "day") === day : true));
  return [...list].sort((a, b) => (sessionStart(a) ?? 1e9) - (sessionStart(b) ?? 1e9));
}

export function agendaDays(sessions) {
  const first = new Map();
  for (const s of sessions || []) {
    const label = field(s, "day");
    if (!label) continue;
    const date = field(s, "date");
    if (!first.has(label) || (date && (!first.get(label) || date < first.get(label)))) first.set(label, date);
  }
  // Dated days in order, then the ones that are only a name.
  return [...first].sort(([a, x], [b, y]) => (x || "9999").localeCompare(y || "9999") || a.localeCompare(b, undefined, { numeric: true })).map(([label]) => label);
}

export function agendaTracks(sessions) {
  return [...new Set((sessions || []).map((s) => field(s, "track")))]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
}

export function agendaRooms(sessions) {
  return [...new Set((sessions || []).map((s) => field(s, "room")))]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
}

export function splitNowNext(sessions, nowMins) {
  const live = [];
  const upcoming = [];
  for (const s of sessions) {
    const start = sessionStart(s);
    if (start == null) continue;
    const end = sessionEnd(s) ?? start + 60;
    if (start <= nowMins && nowMins < end) live.push(s);
    else if (start > nowMins) upcoming.push(s);
  }
  return { live, upcoming };
}

function overlaps(a, b) {
  const dates = [field(a, "date"), field(b, "date")];
  if (dates[0] && dates[1] ? dates[0] !== dates[1] : field(a, "day") !== field(b, "day")) return false;
  const aStart = sessionStart(a);
  const bStart = sessionStart(b);
  if (aStart == null || bStart == null) return false;
  return aStart < bStart + sessionDuration(b) && bStart < aStart + sessionDuration(a);
}

const OFF = new Set(["Cancelled"]);
export const speakerIdsOf = (s) => (Array.isArray(s?.config?.speakerIds) ? s.config.speakerIds.filter(Boolean) : []);
const names = (text) => String(text || "").split(/[,;&]| and /i).map((n) => n.trim()).filter(Boolean);

// Who and what a session occupies. `speakers` (records) lets a typed name match the same person picked from the list.
function claims(s, speakers) {
  const out = new Map();
  const ids = speakerIdsOf(s);
  for (const id of ids) out.set(`speaker:${id}`, { kind: "speaker", value: speakers.find((p) => p.id === id)?.name || field(s, "speaker") || "A speaker" });
  if (!ids.length) {
    for (const name of names(field(s, "speaker"))) {
      const known = speakers.filter((p) => p.name?.trim().toLowerCase() === name.toLowerCase());
      out.set(known.length === 1 ? `speaker:${known[0].id}` : `name:${name.toLowerCase()}`, { kind: "speaker", value: name });
    }
  }
  const room = field(s, "room");
  if (room) out.set(`room:${room.toLowerCase()}`, { kind: "room", value: room });
  return out;
}

// Every pair of sessions that needs the same speaker or room at the same time. Sessions of different events never clash on a room.
export function findConflicts(sessions, speakers = []) {
  const buckets = new Map();
  for (const s of sessions || []) {
    if (OFF.has(s.status)) continue;
    for (const [key, claim] of claims(s, speakers)) {
      const bucket = claim.kind === "room" ? `${key}|${field(s, "eventId")}` : key;
      if (!buckets.has(bucket)) buckets.set(bucket, { ...claim, list: [] });
      buckets.get(bucket).list.push(s);
    }
  }
  const pairs = [];
  for (const { kind, value, list } of buckets.values()) {
    for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) if (overlaps(list[i], list[j])) pairs.push({ kind, value, a: list[i], b: list[j] });
  }
  return { pairs, ids: new Set(pairs.flatMap((p) => [p.a.id, p.b.id])) };
}

// The clashes one session would cause, for the warning in its form: [{ kind, value, with }].
export function clashesOf(session, others, speakers = []) {
  const rest = (others || []).filter((s) => s.id !== session.id);
  return findConflicts([session, ...rest], speakers).pairs
    .filter((p) => p.a.id === session.id || p.b.id === session.id)
    .map((p) => ({ kind: p.kind, value: p.value, with: p.a.id === session.id ? p.b : p.a }));
}

// Seats left, or null when the session has no limit. Matches events.session_capacity in the database.
export function sessionCapacity(config) {
  const n = /^\d{1,6}$/.test(String(config?.capacity ?? "")) ? Number(config.capacity) : 0;
  return config?.signup === "places" && n > 0 ? n : null;
}
export function placesLeft(config, going) {
  const capacity = sessionCapacity(config);
  return capacity == null ? null : Math.max(0, capacity - (Number(going) || 0));
}
