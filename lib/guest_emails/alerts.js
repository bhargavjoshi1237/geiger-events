// When an event's alerts are due, and what they say. Pure: `facts` holds the counts, `now` is passed in.

import { emailShell, escapeHtml as esc, paragraph } from "../sourcing/email.js";
import { eventStart } from "../push/server/time.js";
import { dateToWall, safeZone, wallToDate } from "../meetings/time.js";
import { eventWhen, eventWhere, money } from "./copy.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// A moment that passed longer ago than this is history, not an alert.
const LATE = 2 * DAY;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const offsetMs = (alert) => num(alert.offsetValue) * (alert.offsetUnit === "hours" ? HOUR : DAY);
const offsetText = (alert) => plural(num(alert.offsetValue), alert.offsetUnit === "hours" ? "hour" : "day");

// The last minute of a calendar day in the event's zone.
const endOfDay = (date, zone) => (/^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) ? wallToDate(date, 24 * 60 - 1, zone) : null);

export function eventEnd(event) {
  const meta = event.metadata || {};
  const date = meta.endDate || event.event_date;
  if (!date) return null;
  if (meta.endTime) return eventStart({ ...event, event_date: date, event_time: meta.endTime }).start;
  return endOfDay(date, safeZone(event.timezone));
}

// The next moment any ticket goes on sale, from its ticket type's schedule.
function salesOpen(facts) {
  const opens = (facts.opensAt || []).filter(Boolean).map((d) => d.getTime());
  return opens.length ? new Date(Math.min(...opens)) : null;
}

function timed(alert, moment, now, before) {
  if (!moment || num(alert.offsetValue) < 1) return null;
  const at = moment.getTime() + (before ? -1 : 1) * offsetMs(alert);
  const t = now.getTime();
  if (t < at || t > (before ? moment.getTime() : at + LATE)) return null;
  return moment.toISOString();
}

const CHECKS = {
  before_event_start: (a, e, f, now) => {
    const { start } = eventStart(e);
    const key = timed(a, start, now, true);
    return key && { key, line: `${e.name} starts in less than ${offsetText(a)}.` };
  },
  before_reg_close: (a, e, f, now) => {
    const key = timed(a, endOfDay(e.metadata?.rsvp?.deadline, safeZone(e.timezone)), now, true);
    return key && { key, line: `Registration for ${e.name} closes in less than ${offsetText(a)}.` };
  },
  before_sales_open: (a, e, f, now) => {
    const key = timed(a, salesOpen(f), now, true);
    return key && { key, line: `Tickets for ${e.name} go on sale in less than ${offsetText(a)}.` };
  },
  after_event_end: (a, e, f, now) => {
    const key = timed(a, eventEnd(e), now, false);
    return key && { key, line: `${e.name} ended ${offsetText(a)} ago.` };
  },
  low_inventory: (a, e, f) => f.remaining !== null && f.remaining > 0 && f.remaining <= num(a.threshold) && { key: "low", line: `Only ${plural(f.remaining, "ticket")} left for ${e.name}.` },
  sell_through: (a, e, f) => f.capacity > 0 && (f.sold / f.capacity) * 100 >= num(a.threshold) && { key: `at${num(a.threshold)}`, line: `${e.name} has sold ${Math.floor((f.sold / f.capacity) * 100)}% of its capacity.` },
  sold_out: (a, e, f) => (e.status === "Sold out" || f.remaining === 0) && { key: "soldout", line: `${e.name} has sold out.` },
  revenue_milestone: (a, e, f) => f.revenue >= num(a.threshold) && num(a.threshold) > 0 && { key: `at${num(a.threshold)}`, line: `${e.name} has taken ${money(f.revenue, e.metadata?.payments?.currency)}.` },
  stalled_sales: (a, e, f, now) => {
    const since = f.lastOrderAt ? new Date(f.lastOrderAt) : null;
    const { start } = eventStart(e);
    if (!since || e.status !== "On Sale" || (start && start < now) || now - since < num(a.threshold) * DAY) return null;
    return { key: since.toISOString(), line: `${e.name} has had no sales for ${plural(num(a.threshold), "day")}.` };
  },
  reg_milestone: (a, e, f) => f.registrations >= num(a.threshold) && num(a.threshold) > 0 && { key: `at${num(a.threshold)}`, line: `${e.name} has reached ${plural(num(a.threshold), "registration")}.` },
  waitlist_threshold: (a, e, f) => f.waitlisted >= num(a.threshold) && num(a.threshold) > 0 && { key: `at${num(a.threshold)}`, line: `${plural(f.waitlisted, "person").replace("persons", "people")} on the waitlist for ${e.name}.` },
  new_registration: (a, e, f, now) => {
    const recent = f.newRegistrations || [];
    if (!a.digest) return recent.filter((r) => now - new Date(r.created_at) < 2 * HOUR).map((r) => ({ key: r.id, line: `${r.name || r.email || "A guest"} registered for ${e.name}.` }));
    const wall = dateToWall(now, safeZone(e.timezone));
    const count = recent.filter((r) => now - new Date(r.created_at) < DAY).length;
    return count > 0 && wall && wall.minutes >= 8 * 60 && { key: wall.date, line: `${plural(count, "new registration")} for ${e.name} in the last 24 hours.` };
  },
};

// [{ alert, key, line }] for every enabled alert whose moment has come.
export function dueAlerts(event, facts, now = new Date()) {
  const alerts = Array.isArray(event.metadata?.alerts) ? event.metadata.alerts : [];
  return alerts.flatMap((alert) => {
    if (!alert?.id || alert.enabled === false || !CHECKS[alert.trigger]) return [];
    const hits = CHECKS[alert.trigger](alert, event, facts, now);
    return [hits].flat().filter(Boolean).map((hit) => ({ alert, key: `alert:${event.id}:${alert.id}:${alert.trigger}:${hit.key}`, line: hit.line }));
  });
}

export const parseEmails = (text) =>
  [...new Set(String(text || "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)))];

export function alertEmail({ event, line, url, guest = false }) {
  const when = eventWhen(event);
  const where = eventWhere(event);
  return {
    subject: line.replace(/\.$/, ""),
    html: emailShell({
      eyebrow: guest ? event.organizer || "Geiger Events" : "Geiger Events alert",
      heading: event.name || "Your event",
      body: paragraph(esc(line)) + (when || where ? paragraph(esc([when, where].filter(Boolean).join(" · "))) : ""),
      cta: url ? { url, label: guest ? "View the event" : "Open Geiger Events" } : null,
      footer: guest
        ? `You're receiving this because you're a guest of ${event.name}. Sent by Geiger Events for the organiser.`
        : "You're receiving this because this address is on an alert in Geiger Events. Change it under the event's Alerts.",
    }),
  };
}
