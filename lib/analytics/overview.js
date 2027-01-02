import { change, count, moneyChange, moneyList, percent } from "./figures.js";

// The Overview screen's figures, from the one report `events.report_overview` returns. Pure. A `scope` is a list of event ids; empty means all.

const inScope = (rows, scope, key) => (scope?.length ? (rows || []).filter((r) => scope.includes(r[key])) : rows || []);
const total = (rows, field) => rows.reduce((n, r) => n + (Number(r[field]) || 0), 0);

export function summary(data) {
  const events = data?.events || [];
  return [
    { label: "Events", value: count(events.length) },
    { label: "Upcoming", value: count(events.filter((e) => e.upcoming).length) },
    { label: "Attendees", value: count(data?.expected) },
  ];
}

const AGAINST = "Last 30 days vs the 30 before";
export function headline(data) {
  const now = data?.spans?.now || {};
  const before = data?.spans?.before || {};
  return [
    { label: "Sign-ups", value: count(data?.signups), ...change(now.signups, before.signups), footer: AGAINST },
    { label: "Net revenue", value: moneyList(data?.money, "net"), ...moneyChange(now.money, before.money, "net"), footer: "After refunds, as in Orders" },
    { label: "Checked in", value: count(data?.arrived), ...change(now.arrived, before.arrived), footer: AGAINST },
    { label: "New RSVPs", value: count(now.rsvps), ...change(now.rsvps, before.rsvps), footer: AGAINST },
  ];
}

// What the trend chart can show. Revenue is one choice per currency, so two are never drawn as one line.
export function trendChoices(data) {
  const currencies = [...new Set((data?.money || []).map((m) => m.currency))];
  return [
    { value: "rsvps", label: "RSVPs" },
    { value: "tickets", label: "Tickets sold" },
    ...currencies.map((c) => ({ value: `revenue:${c}`, label: currencies.length > 1 ? `Revenue (${c.toUpperCase()})` : "Revenue" })),
  ];
}

const weekName = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });

export function trendSeries(data, choice, scope) {
  const [kind, currency = ""] = String(choice).split(":");
  const rows = inScope(data?.trend, scope, "event").filter((r) => r.kind === kind && (!currency || r.currency === currency));
  return (data?.weeks || []).map((week) => ({ label: weekName(week), value: Math.round(total(rows.filter((r) => r.week === week), "value") * 100) / 100 }));
}

// Tickets by type, biggest first; past five types the rest become "Other".
export function ticketMix(data, scope) {
  const names = new Map();
  for (const r of inScope(data?.mix, scope, "event")) names.set(r.name, (names.get(r.name) || 0) + (Number(r.tickets) || 0));
  const sorted = [...names].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, 5).map(([label, value], i) => ({ key: `type${i}`, label, value }));
  const rest = sorted.slice(5).reduce((n, [, v]) => n + v, 0);
  return rest ? [...top, { key: "other", label: "Other", value: rest }] : top;
}

export const funnel = (data) => [
  { key: "registered", label: "Signed up", short: "Signed up", value: Number(data?.signups) || 0 },
  { key: "confirmed", label: "Confirmed or holding a ticket", short: "Confirmed", value: Number(data?.expected) || 0 },
  { key: "checkedin", label: "Checked in", short: "Checked in", value: Number(data?.arrived) || 0 },
];

const gauge = (part, of, words) => ({ pct: of > 0 ? Math.min(100, Math.round((part / of) * 100)) : 0, footnote: of > 0 ? `${count(part)} of ${count(of)} ${words}` : "" });

// Only events with a capacity can be part sold.
export function sellThrough(data, scope) {
  const rows = inScope(data?.events, scope, "id").filter((e) => e.capacity > 0);
  return rows.length ? gauge(total(rows, "tickets"), total(rows, "capacity"), "seats sold") : { pct: 0, footnote: "No event here has a capacity set" };
}

// Only events that have started, and where someone checked in: before that, nobody is late.
export function showedUp(data, scope) {
  const rows = inScope(data?.events, scope, "id").filter((e) => e.started && e.arrived > 0);
  return rows.length ? gauge(total(rows, "came"), total(rows, "expected"), "expected guests came") : { pct: 0, footnote: "Nobody has checked in yet" };
}

const share = (e) => (e.capacity > 0 ? e.tickets / e.capacity : 0);

// Best sellers first. Money is only ranked within a currency, the most used one first.
export function topEvents(data, scope, sortBy) {
  const order = (data?.money || []).map((m) => m.currency);
  const main = (e) => [...(e.money || [])].sort((a, b) => order.indexOf(a.currency) - order.indexOf(b.currency))[0];
  const rows = inScope(data?.events, scope, "id").map((e) => ({ ...e, pct: e.capacity > 0 ? percent(e.tickets, e.capacity) : "", share: share(e), revenue: moneyList(e.money, "net") }));
  const byMoney = (a, b) => {
    const [x, y] = [main(a), main(b)];
    if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1);
    return order.indexOf(x.currency) - order.indexOf(y.currency) || y.net - x.net;
  };
  return rows.sort((a, b) => (sortBy === "revenue" ? byMoney(a, b) : b.share - a.share) || b.tickets - a.tickets).slice(0, 5);
}

export function waiting(data) {
  const events = data?.events || [];
  const spread = Number(data?.waitlist?.events) || 0;
  return {
    refunds: Number(data?.refunds) || 0,
    disputes: Number(data?.disputes) || 0,
    waitlist: Number(data?.waitlist?.people) || 0,
    waitlistEvents: spread,
    capacity: events.filter((e) => e.upcoming && share(e) >= 0.9).length,
    drafts: events.filter((e) => e.status === "Draft").length,
  };
}
