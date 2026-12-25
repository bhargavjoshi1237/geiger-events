import { addDays, daysBetween } from "./figures.js";

// The forecast, kept simple enough to explain in a line: carry the last 14 full days on until the event. Pure.

export const WINDOW = 14;
export const MIN_ORDERS = 10;
export const METHOD = `Takes the average daily sales of the last ${WINDOW} full days and carries it on until the event, never past capacity. Low and high use the slower and the faster of those two weeks.`;

const sum = (rows, field) => rows.reduce((n, r) => n + (Number(r[field]) || 0), 0);

// `event` is one entry of events.report_pace: { date, today, capacity, days: [{ day, currency, tickets, orders, net }] }.
export function forecastEvent(event) {
  const days = [...(event.days || [])].sort((a, b) => a.day.localeCompare(b.day));
  const sold = sum(days, "tickets");
  const orders = sum(days, "orders");
  const daysLeft = Math.max(0, daysBetween(event.today, event.date));
  const base = { id: event.id, name: event.name, date: event.date, capacity: Number(event.capacity) || 0, sold, orders, daysLeft, money: byCurrency(days) };
  const first = days[0]?.day;
  const age = first ? daysBetween(first, event.today) : 0;
  if (!first) return { ...base, ready: false, why: "No tickets sold yet." };
  if (age < WINDOW) return { ...base, ready: false, why: `Needs ${WINDOW} days of sales. The first was ${age === 0 ? "today" : age === 1 ? "yesterday" : `${age} days ago`}.` };
  if (orders < MIN_ORDERS) return { ...base, ready: false, why: `Needs at least ${MIN_ORDERS} orders. It has ${orders}.` };

  const between = (from, to) => days.filter((d) => d.day >= addDays(event.today, from) && d.day <= addDays(event.today, to));
  const recent = between(-WINDOW, -1);
  const older = sum(between(-WINDOW, -WINDOW / 2 - 1), "tickets") / (WINDOW / 2);
  const newer = sum(between(-WINDOW / 2, -1), "tickets") / (WINDOW / 2);
  const pace = sum(recent, "tickets") / WINDOW;
  const room = base.capacity > 0 ? Math.max(0, base.capacity - sold) : Infinity;
  const more = (rate) => Math.min(room, rate * daysLeft);
  const extra = more(pace);
  // Each currency keeps its own share of the recent sales; the cap on tickets lowers the money with it.
  const held = pace * daysLeft > 0 ? extra / (pace * daysLeft) : 0;
  const money = base.money.map((m) => ({ currency: m.currency, now: m.net, expected: m.net + (sum(recent.filter((d) => d.currency === m.currency), "net") / WINDOW) * daysLeft * held }));
  return {
    ...base,
    ready: true,
    pace,
    expected: Math.round(sold + extra),
    low: Math.round(sold + more(Math.min(older, newer))),
    high: Math.round(sold + more(Math.max(older, newer))),
    money,
    fullOn: base.capacity > 0 && pace > 0 && room / pace <= daysLeft ? addDays(event.today, Math.ceil(room / pace)) : null,
  };
}

function byCurrency(days) {
  const sums = new Map();
  for (const d of days) sums.set(d.currency, (sums.get(d.currency) || 0) + (Number(d.net) || 0));
  return [...sums].map(([currency, net]) => ({ currency, net }));
}

// Tickets sold so far day by day, then the forecast to the event's date: { labels: [day], sold: [], expected: [], low: [], high: [] }.
export function forecastLine(event, forecast) {
  const first = event.days?.map((d) => d.day).sort()[0];
  if (!first) return { days: [], sold: [], expected: [], low: [], high: [] };
  const perDay = new Map();
  for (const d of event.days) perDay.set(d.day, (perDay.get(d.day) || 0) + (Number(d.tickets) || 0));
  const out = { days: [], sold: [], expected: [], low: [], high: [] };
  let total = 0;
  for (let day = first; day <= event.date; day = addDays(day, 1)) {
    const past = day <= event.today;
    if (past) total += perDay.get(day) || 0;
    out.days.push(day);
    out.sold.push(past ? total : null);
    const ahead = forecast.ready && day >= event.today && forecast.daysLeft > 0 ? daysBetween(event.today, day) / forecast.daysLeft : null;
    for (const line of ["expected", "low", "high"]) out[line].push(ahead === null ? null : Math.round((forecast.sold + (forecast[line] - forecast.sold) * ahead) * 10) / 10);
  }
  return out;
}
