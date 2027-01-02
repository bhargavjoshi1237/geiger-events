import { eventStartsAt } from "./event_moment.js";
import { shareOut } from "./tax.js";

// Paying in parts: a deposit now, then equal payments charged to the same card. Amounts are whole numbers of the smallest unit. Pure.

const DAY = 86_400_000;
const STEP_DAYS = { weekly: 7, biweekly: 14 };
const MOST_PARTS = 12;
// The last payment has to clear before the doors open.
const CLEAR_DAYS = 2;
// Stripe refuses very small card charges.
const SMALLEST_PART = 100;

export const CADENCE_WORDS = { weekly: "every week", biweekly: "every 2 weeks", monthly: "every month" };

// The nth payment date after `from`; a shorter month uses its last day.
export function dueDate(from, cadence, n) {
  if (STEP_DAYS[cadence]) return new Date(from.getTime() + n * STEP_DAYS[cadence] * DAY);
  const at = new Date(from);
  const day = at.getUTCDate();
  at.setUTCDate(1);
  at.setUTCMonth(at.getUTCMonth() + n);
  const last = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate();
  at.setUTCDate(Math.min(day, last));
  return at;
}

// The schedule this order could be paid on, or null when plans are off, the event is too close, or the parts would be too small.
export function planFor(event, total, now = new Date()) {
  const c = event?.paymentPlan || {};
  if (!c.enabled || !(total > 0)) return null;
  const start = eventStartsAt(event);
  if (!start) return null;
  const cadence = STEP_DAYS[c.cadence] ? c.cadence : "monthly";
  const wanted = Math.max(1, Math.min(MOST_PARTS, Math.floor(Number(c.installments) || 1)));
  const lastDay = start.getTime() - CLEAR_DAYS * DAY;
  const dates = Array.from({ length: wanted }, (_, i) => dueDate(now, cadence, i + 1)).filter((d) => d.getTime() <= lastDay);
  if (!dates.length) return null;

  const percent = Math.max(1, Math.min(90, Number(c.depositPercent) || 0));
  const deposit = Math.round((total * percent) / 100);
  const parts = shareOut(total - deposit, dates.map(() => 1));
  if (deposit < SMALLEST_PART || parts.some((p) => p < SMALLEST_PART)) return null;
  return {
    cadence,
    deposit,
    lateFee: Math.max(0, Number(c.lateFee) || 0),
    installments: dates.map((d, i) => ({ amount: parts[i], dueAt: d.toISOString() })),
  };
}
