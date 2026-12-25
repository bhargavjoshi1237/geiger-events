// How long a membership runs. Pure.

// A member may buy the next period this many days before the current one ends.
export const RENEW_WINDOW_DAYS = 30;

const MONTHS = { monthly: 1, yearly: 12 };

export const renewsBy = (billingPeriod) => (billingPeriod === "monthly" ? "month" : billingPeriod === "yearly" ? "year" : null);

// The same day of the month later on; a shorter month ends it on its last day. Null for a one-time membership, which never ends.
export function planExpiry(billingPeriod, from = new Date()) {
  const months = MONTHS[billingPeriod];
  if (!months) return null;
  const at = new Date(from);
  const day = at.getUTCDate();
  at.setUTCDate(1);
  at.setUTCMonth(at.getUTCMonth() + months);
  const last = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate();
  at.setUTCDate(Math.min(day, last));
  return at.toISOString();
}

// The later of what the member already has and the period Stripe says is paid (in seconds). Null when nothing moves.
export function extendedExpiry(current, paidUntilSeconds) {
  if (!paidUntilSeconds) return null;
  const paid = new Date(paidUntilSeconds * 1000);
  return current && new Date(current) >= paid ? null : paid.toISOString();
}
