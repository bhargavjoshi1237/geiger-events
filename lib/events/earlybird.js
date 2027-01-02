
import { eventMoment } from "./event_moment.js";
import { eventMoney } from "./money.js";

export const EMPTY_EARLYBIRD = {
  mode: "percent",
  percent: 15,
  amount: 0,
  startAt: "",
  endAt: "",
  note: "",
};

export function normalizeEarlybird(cfg) {
  const c = { ...EMPTY_EARLYBIRD, ...(cfg || {}) };
  return {
    ...c,
    mode: c.mode === "flat" ? "flat" : "percent",
    percent: Number(c.percent) || 0,
    amount: Number(c.amount) || 0,
  };
}

export function earlybirdEnabled(event) {
  if (!event?.ticketRules?.earlybird) return false;
  const c = normalizeEarlybird(event.earlybird);
  return c.mode === "flat" ? c.amount > 0 : c.percent > 0;
}

export function earlybirdActive(event, now = new Date()) {
  if (!earlybirdEnabled(event)) return false;
  const c = normalizeEarlybird(event.earlybird);
  // The window is typed in the event's own time zone, so it opens at the same moment for every buyer.
  const from = eventMoment(c.startAt, event.timezone);
  if (from && now < from) return false;
  const until = eventMoment(c.endAt, event.timezone, { endOfDay: true });
  if (until && now > until) return false;
  return true;
}

// Amount taken off `price` while the early-bird window is open: rounded to cents and never more than the price itself.
export function earlybirdReduction(event, price, now = new Date()) {
  if (!earlybirdActive(event, now)) return 0;
  const c = normalizeEarlybird(event.earlybird);
  const p = Number(price) || 0;
  if (p <= 0) return 0;
  // Worked in whole cents, so it rounds exactly as the database does.
  const off = c.mode === "flat" ? Math.round(c.amount * 100) : Math.round((Math.round(p * 100) * c.percent) / 100);
  return Math.max(0, Math.min(off / 100, p));
}

export function earlybirdPrice(event, price, now = new Date()) {
  const p = Number(price) || 0;
  return Math.max(0, p - earlybirdReduction(event, p, now));
}

// Whether a discount code may be used while early-bird pricing is on.
export const earlybirdTakesCodes = (event, now = new Date()) => event?.earlybird?.stackable !== false || !earlybirdActive(event, now);

export function earlybirdLabel(event) {
  const c = normalizeEarlybird(event?.earlybird);
  return c.mode === "flat" ? `${eventMoney(event)(c.amount)} off` : `${c.percent}% off`;
}
