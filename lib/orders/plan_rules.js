// What happens to a payment plan's payment when the card is refused. Pure.

export const MAX_ATTEMPTS = 4;
const DAY = 86_400_000;
// Days to wait after the 1st, 2nd and 3rd refusal.
const WAITS = [2, 3, 5];

export const owed = (row) => Number(row.amount) + Number(row.late_fee || 0);

// The row's next state after refusal number `attempts`. The late fee is added once, at the first refusal.
export function afterRefusal(row, { lateFee = 0, message = "", now = new Date() }) {
  const attempts = Number(row.attempts || 0) + 1;
  const last = attempts >= MAX_ATTEMPTS;
  return {
    status: last ? "failed" : "scheduled",
    attempts,
    late_fee: Math.max(Number(row.late_fee || 0), attempts === 1 ? lateFee : 0),
    next_attempt_at: last ? null : new Date(now.getTime() + WAITS[attempts - 1] * DAY).toISOString(),
    claimed_at: null,
    last_error: String(message || "The card was declined.").slice(0, 300),
  };
}

// Splits a refund over the payments that were made, newest first. `payments` is [{ intent, paid, refunded }]; null when they don't cover it.
export function spreadRefund(payments, amount) {
  let left = amount;
  const parts = [];
  for (const p of [...payments].reverse()) {
    const take = Math.min(left, Math.max(0, p.paid - p.refunded));
    if (take > 0) parts.push({ ...p, amount: take });
    left -= take;
  }
  return left > 0 ? null : parts;
}

export const paidSoFar = (payments) => payments.reduce((sum, p) => sum + p.paid - p.refunded, 0);
