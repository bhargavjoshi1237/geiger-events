// One change across many events: what each one's values become, and why an event is left out. Pure; events.bulk_edit_events saves the result.

import { dateToWall, safeZone } from "../meetings/time.js";
import { eventMoment } from "./event_moment.js";
import { eventMoney } from "./money.js";
import { NOT_COPIED, addDays, shiftDates } from "./recurrence.js";

export const MAX_BULK_EVENTS = 200;
export const ALL_TICKETS = "";

// Where the event's own fields live in the table; everything else on the event is in its settings.
const COLUMNS = { status: "status", visibility: "visibility", isListable: "is_listable", date: "event_date", time: "event_time" };
const NOT_SETTINGS = new Set([
  ...Object.keys(COLUMNS), "id", "name", "type", "venue", "venueId", "address", "city", "timezone", "capacity", "sold", "revenue", "organizer", "summary",
  "coverUrl", "gallery", "seriesId", "projectId", "createdBy", "createdAt", "locked",
]);
// Currencies Stripe charges in whole units.
const WHOLE = new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"]);
const LABELS = { status: "Status", visibility: "Visibility", isListable: "Event wall" };
const say = (field, value) => (field === "isListable" ? (value ? "Shown" : "Hidden") : value);
const list = (value) => (Array.isArray(value) ? value : []);
const priceOf = (ticket) => Number(ticket?.price) || 0;
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Every ticket name on these events, for choosing which price to change.
export function ticketNames(events) {
  const names = new Map();
  for (const event of events) for (const t of list(event.tickets)) if (t?.name) names.set(t.name.trim().toLowerCase(), t.name.trim());
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

function newPrice(price, { how, unit, amount, round }, currency) {
  const by = unit === "percent" ? (price * amount) / 100 : amount;
  const next = how === "set" ? amount : how === "down" ? price - by : price + by;
  return round || WHOLE.has(currency) ? Math.round(next) : Math.round((next + Number.EPSILON) * 100) / 100;
}

function planPrices(event, change) {
  const money = eventMoney(event);
  const currency = String(event.payments?.currency || "usd").toLowerCase();
  const wanted = change.ticket.trim().toLowerCase();
  const tickets = list(event.tickets);
  // A free ticket stays free unless it was chosen by name.
  const chosen = tickets.filter((t) => (wanted ? t.name?.trim().toLowerCase() === wanted : priceOf(t) > 0));
  if (!chosen.length) return { skip: wanted ? `No ticket called ${change.ticket.trim()}` : "No paid tickets" };
  const next = new Map(chosen.map((t) => [t, newPrice(priceOf(t), change, currency)]));
  const lost = chosen.find((t) => next.get(t) <= 0 && priceOf(t) > 0 && change.how !== "set");
  if (lost) return { skip: `${lost.name || "A ticket"} costs only ${money(priceOf(lost))}, so it would become free` };
  const moved = chosen.filter((t) => next.get(t) !== priceOf(t));
  return {
    lines: moved.map((t) => ({ label: t.name || "Ticket", from: money(priceOf(t)), to: money(next.get(t)) })),
    settings: moved.length ? { tickets: tickets.map((t) => (moved.includes(t) ? { ...t, price: next.get(t) } : t)) } : {},
  };
}

function planDates(event, change, now) {
  if (!event.date) return { skip: "No date set yet" };
  const zone = safeZone(event.timezone);
  const today = dateToWall(now, zone).date;
  const columns = {};
  const settings = {};
  if (change.days) {
    columns.date = addDays(event.date, change.days);
    // An event people can already buy keeps what has passed, so a sale that is open doesn't close again and an early bird that ended stays ended.
    const live = (event.status || "Draft") !== "Draft" && event.date >= today;
    const stays = live ? (value) => (value.length === 10 ? value < today : (eventMoment(value, zone)?.getTime() ?? Infinity) <= now.getTime()) : null;
    for (const [key, value] of Object.entries(event)) {
      if (NOT_SETTINGS.has(key) || NOT_COPIED.includes(key)) continue;
      const next = shiftDates(value, change.days, zone, key, stays);
      if (!same(next, value)) settings[key] = next;
    }
  }
  if (change.time && change.time !== event.time) columns.time = change.time;
  const lines = [];
  if (columns.date) lines.push({ label: "Date", from: event.date, to: columns.date, date: true });
  if (columns.time) lines.push({ label: "Start time", from: event.time || "Not set", to: columns.time });
  return { lines, columns, settings, movesOthers: Object.keys(settings).length > 0, past: Boolean(columns.date) && columns.date < today };
}

function planField(event, change) {
  const { field, value } = change;
  if (same(event[field] ?? (field === "isListable" ? false : ""), value)) return { lines: [] };
  return { lines: [{ label: LABELS[field], from: say(field, event[field]) || "Not set", to: say(field, value) }], columns: { [field]: value } };
}

// "" once the form says enough to work out a preview.
export function changeProblem(change) {
  if (change.kind === "prices") {
    if (change.amount === "" || !Number.isFinite(Number(change.amount)) || Number(change.amount) < 0) return "Enter an amount.";
    if (change.how !== "set" && !(Number(change.amount) > 0)) return "Enter an amount above zero.";
    if (change.how === "down" && change.unit === "percent" && Number(change.amount) >= 100) return "Lower prices by less than 100%.";
    return "";
  }
  if (change.kind === "dates") return Number.isInteger(change.days) && Math.abs(change.days) <= 3650 && (change.days || change.time) ? "" : "Choose how far to move the events, or a new start time.";
  return change.field && change.value !== "" && change.value != null ? "" : "Choose a new value.";
}

// One row per event: { event, lines, skip, notifies, edit }. `edit` is what gets saved, with the values it was worked out from.
export function planBulkEdit(events, raw, { access = () => ({ canEdit: true, canPublish: true }), now = new Date() } = {}) {
  if (changeProblem(raw)) return [];
  const change = raw.kind === "prices" ? { ticket: ALL_TICKETS, ...raw, amount: Number(raw.amount), unit: raw.how === "set" ? "amount" : raw.unit } : raw;
  return events.map((event) => {
    const { canEdit, canPublish } = access(event.id);
    if (change.kind === "field" ? !canPublish : !canEdit) return { event, lines: [], skip: "Your role can't change this" };
    const plan = change.kind === "prices" ? planPrices(event, change) : change.kind === "dates" ? planDates(event, change, now) : planField(event, change);
    if (plan.skip) return { event, lines: [], skip: plan.skip };
    if (!plan.lines.length) return { event, lines: [], skip: "Already set this way" };
    const columns = plan.columns || {};
    const settings = plan.settings || {};
    const today = dateToWall(now, safeZone(event.timezone)).date;
    return {
      event,
      lines: plan.lines,
      skip: "",
      movesOthers: Boolean(plan.movesOthers),
      past: Boolean(plan.past),
      // The database emails ticket holders when a live event's date or time changes (events.guest_email_on_event).
      notifies: change.kind === "dates" && event.sold > 0 && !["Draft", "Ended", "Cancelled"].includes(event.status) && (event.date >= today || (columns.date || "") >= today),
      edit: {
        id: event.id,
        columns: Object.fromEntries(Object.entries(columns).map(([k, v]) => [COLUMNS[k], v])),
        settings,
        seenColumns: Object.fromEntries(Object.keys(columns).map((k) => [COLUMNS[k], k === "isListable" ? Boolean(event[k]) : event[k] || null])),
        seenSettings: Object.fromEntries(Object.keys(settings).map((k) => [k, event[k] ?? null])),
      },
    };
  });
}

// The edit that puts an event back, as long as nobody has changed those values since.
export const undoEdit = (edit) => ({ id: edit.id, columns: edit.seenColumns, settings: edit.seenSettings, seenColumns: edit.columns, seenSettings: edit.settings });
