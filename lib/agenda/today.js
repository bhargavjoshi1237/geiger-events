// Which sessions a screen in the venue shows now: today's, never another day's that happens to be at the same time. Pure.

import { agendaDays, sessionsForDay, splitNowNext } from "./sessions.js";

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const text = (v) => String(v ?? "").trim();
const dateOf = (v) => /^\d{4}-\d{2}-\d{2}/.exec(text(v))?.[0] || "";
const plus = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const pad = (n) => String(n).padStart(2, "0");
const localDate = (now) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const longDay = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });

// Each named day's date: from a session that has one, else counted from the event's first day for names such as "Friday" or "Day 2". "" when it can't be known.
export function dayDates(sessions, event) {
  const first = dateOf(event?.date);
  const days = agendaDays(sessions);
  const guess = (day) => {
    if (!first) return "";
    const word = /^[a-z]{3,}/i.exec(day)?.[0].toLowerCase();
    const named = word ? WEEKDAYS.findIndex((w) => w.startsWith(word)) : -1;
    if (named >= 0) return plus(first, (named - new Date(`${first}T00:00:00Z`).getUTCDay() + 7) % 7);
    const nth = Number(/^day\s*(\d{1,2})\b/i.exec(day)?.[1] || 0);
    if (nth) return plus(first, nth - 1);
    return days.length === 1 ? first : "";
  };
  return new Map(days.map((day) => [
    day,
    (sessions || []).filter((s) => text(s.config?.day) === day).map((s) => dateOf(s.config?.date)).filter(Boolean).sort()[0] || guess(day),
  ]));
}

// { list, live, upcoming, label }. Without a picked day it is today's sessions, or the next day that has some. A session whose day can't be known is left out.
export function onNow(sessions, { event = null, day = "", now = new Date() } = {}) {
  const shown = sessionsForDay((sessions || []).filter((s) => s.status !== "Cancelled"), day);
  const dates = dayDates(sessions, event);
  const today = localDate(now);
  const clock = now.getHours() * 60 + now.getMinutes();
  const show = (list, date, label) => ({ list, label, ...splitNowNext(list, !date || date === today ? clock : date > today ? -1 : 24 * 60) });
  if (day) return show(shown, dates.get(day), day);

  const dateFor = (s) => dateOf(s.config?.date) || (text(s.config?.day) ? dates.get(text(s.config.day)) : dates.size ? "" : dateOf(event?.date));
  const dated = shown.map((s) => [s, dateFor(s)]);
  // An agenda of one day without any date: it can only be today.
  if (dates.size <= 1 && dated.every(([, date]) => !date)) return show(shown, "", "");
  const pick = dated.map(([, date]) => date).filter((date) => date && date >= today).sort()[0];
  const name = pick && pick !== today ? [...dates].find(([, date]) => date === pick)?.[0] || longDay(pick) : "";
  return show(pick ? dated.filter(([, date]) => date === pick).map(([s]) => s) : [], pick, name);
}
