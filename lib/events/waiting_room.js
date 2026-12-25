import { eventMoment } from "./event_moment.js";

// The waiting room's settings, read the same way as events.waiting_room in the database. Pure.

export const EMPTY_WAITING_ROOM = { enabled: false, startsAt: "", openMinutes: 30, atOnce: 50, minutes: 10, message: "" };

export const WAITING_LIMITS = { openMinutes: [30, 0, 1440], atOnce: [50, 1, 5000], minutes: [10, 5, 30] };

export function wholeBetween(value, [fallback, min, max]) {
  return /^\d{1,8}$/.test(String(value ?? "")) ? Math.min(max, Math.max(min, Number(value))) : fallback;
}

// { on, startsAt, opensAt, atOnce, minutes, message }. Without a start the room is a plain line, first come first served.
export function waitingRoom(event) {
  const cfg = event?.waitingRoom && typeof event.waitingRoom === "object" ? event.waitingRoom : {};
  const startsAt = /T\d{2}:\d{2}$/.test(cfg.startsAt || "") ? eventMoment(cfg.startsAt, event.timezone) : null;
  const openMinutes = wholeBetween(cfg.openMinutes, WAITING_LIMITS.openMinutes);
  return {
    on: cfg.enabled === true,
    startsAt,
    opensAt: startsAt ? new Date(startsAt.getTime() - openMinutes * 60_000) : null,
    atOnce: wholeBetween(cfg.atOnce, WAITING_LIMITS.atOnce),
    minutes: wholeBetween(cfg.minutes, WAITING_LIMITS.minutes),
    message: String(cfg.message || "").trim().slice(0, 500),
  };
}

const SECOND = 1000;

// How long a page waits before it asks again. `jitter` (0 to 1) keeps a full room from asking in the same second.
// It never goes over 45 seconds: the database passes over anyone it hasn't seen for three minutes.
export function nextAsk(answer, { jitter = 0 } = {}) {
  const until = (at) => (at && answer.now ? new Date(at) - new Date(answer.now) : 0);
  const spread = jitter * 4 * SECOND;
  if (answer.state === "early") return Math.min(45 * SECOND, Math.max(SECOND, until(answer.opensAt)) + spread);
  if (answer.state === "before") {
    const left = until(answer.startsAt);
    return left > 0 ? Math.min(45 * SECOND, left + spread) : 2 * SECOND + spread / 2;
  }
  if (answer.state === "in") return 40 * SECOND + spread;
  const ahead = Number(answer.ahead) || 0;
  return (ahead < 100 ? 5 : ahead < 1000 ? 10 : 20) * SECOND + spread;
}

// The same instant on this computer's clock, which may run ahead or behind the server's.
export const onMyClock = (at, answer, now = Date.now()) => now + (new Date(at) - new Date(answer.now));
