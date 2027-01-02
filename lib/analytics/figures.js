import { moneyTotals } from "../orders/money.js";

// Turns what the report functions in the database return into what a chart or a figure shows. Pure.

const DAY = 86_400_000;
const at = (day) => Date.parse(`${day}T00:00:00Z`);
const key = (ms) => new Date(ms).toISOString().slice(0, 10);

export const count = (value) => Math.round(Number(value) || 0).toLocaleString("en-US");

// "42%", or "" when there is nothing to divide by.
export const percent = (part, of, digits = 0) => (Number(of) > 0 ? `${((100 * (Number(part) || 0)) / Number(of)).toFixed(digits).replace(/\.0+$/, "")}%` : "");

// "$120 + €45": each currency on its own.
export const moneyList = (list, field) => moneyTotals(list || [], (m) => m[field]);

// How a figure moved against the period before it. Nothing to compare with gives nothing.
export function change(now, before) {
  if (!(Number(before) > 0)) return {};
  const pct = Math.round(((Number(now) - Number(before)) / Number(before)) * 100);
  return { delta: `${pct >= 0 ? "+" : ""}${pct}%`, trend: pct >= 0 ? "up" : "down" };
}

// Money can only be compared when both periods are in one and the same currency.
export function moneyChange(now, before, field) {
  const [a, b] = [now || [], before || []];
  if (a.length !== 1 || b.length !== 1 || a[0].currency !== b[0].currency) return {};
  return change(a[0][field], b[0][field]);
}

export const addDays = (day, n) => key(at(day) + n * DAY);
export const daysBetween = (from, to) => Math.round((at(to) - at(from)) / DAY);

const label = (day, step) => new Date(at(day)).toLocaleDateString("en-GB", { timeZone: "UTC", ...(step === "month" ? { month: "short", year: "numeric" } : { day: "numeric", month: "short" }) });
const monthOf = (day) => `${day.slice(0, 7)}-01`;
const weekOf = (day) => addDays(day, -((new Date(at(day)).getUTCDay() + 6) % 7));

// Rows with a `day` as an unbroken run of days, weeks or months, whichever fits the length: { step, labels, values: { field: [] } }.
export function timeline(rows, fields, { from = null, to = null } = {}) {
  const days = (rows || []).map((r) => r.day).filter(Boolean).sort();
  const start = from || days[0];
  const last = days.at(-1);
  const end = [to, last].filter(Boolean).sort().at(-1);
  const empty = { step: "day", labels: [], days: [], values: Object.fromEntries(fields.map((f) => [f, []])) };
  if (!start || !end) return empty;
  const span = daysBetween(start, end);
  const step = span <= 62 ? "day" : span <= 400 ? "week" : "month";
  const bucket = step === "day" ? (d) => d : step === "week" ? weekOf : monthOf;
  const keys = [];
  for (let d = start; d <= end; d = addDays(d, 1)) if (keys.at(-1) !== bucket(d)) keys.push(bucket(d));
  const place = new Map(keys.map((k, i) => [k, i]));
  const values = Object.fromEntries(fields.map((f) => [f, keys.map(() => 0)]));
  for (const row of rows || []) {
    const i = place.get(bucket(row.day));
    if (i === undefined) continue;
    for (const f of fields) values[f][i] += Number(row[f]) || 0;
  }
  for (const f of fields) values[f] = values[f].map((v) => Math.round(v * 1000) / 1000);
  return { step, labels: keys.map((k) => label(k, step)), days: keys, values };
}

// Rows of { day, [by]: name, [field]: n } as one line per name, biggest first; past `max` names the rest become "Other".
export function timelineBy(rows, by, field, { from = null, to = null, max = 6 } = {}) {
  const totals = new Map();
  for (const row of rows || []) totals.set(row[by], (totals.get(row[by]) || 0) + (Number(row[field]) || 0));
  const names = [...totals].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const kept = names.length > max ? names.slice(0, max - 1) : names;
  const lines = names.length > max ? [...kept, "Other"] : kept;
  const wide = (rows || []).map((row) => ({ day: row.day, [kept.includes(row[by]) ? row[by] : "Other"]: row[field] }));
  return { names: lines, ...timeline(wide, lines, { from, to }) };
}

export const STEP_WORD = { day: "per day", week: "per week", month: "per month" };

// "18:15" from minutes after midnight.
export const clock = (minute) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

// Arrivals per quarter hour without gaps: { labels, arrivals, total }.
export function arrivalCurve(curve) {
  const people = new Map((curve || []).map((c) => [Number(c.minute), Number(c.people) || 0]));
  if (!people.size) return { labels: [], arrivals: [], total: [] };
  const minutes = [...people.keys()];
  const [first, last] = [Math.min(...minutes), Math.max(...minutes)];
  const labels = [];
  const arrivals = [];
  const total = [];
  for (let m = first; m <= last; m += 15) {
    labels.push(clock(m));
    arrivals.push(people.get(m) || 0);
    total.push((total.at(-1) || 0) + arrivals.at(-1));
  }
  return { labels, arrivals, total };
}
