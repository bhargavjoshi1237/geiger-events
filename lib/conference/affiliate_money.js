import { moneyText } from "../orders/money.js";

// Reading affiliate balances. Pure. Every row is one affiliate in one currency; amounts in different currencies are never added together.
const n = (v) => Number(v) || 0;

export const balanceOf = (r) => ({
  affiliateId: r.affiliate_id, currency: String(r.currency || "usd").toLowerCase(), orders: n(r.orders),
  pending: n(r.pending), approved: n(r.approved), paid: n(r.paid), takenBack: n(r.taken_back), owedBack: n(r.owed_back), payable: n(r.payable),
});

// "$120 + €45" for one column of a set of balances.
export function sumText(balances, pick) {
  const sums = new Map();
  for (const b of balances) sums.set(b.currency, (sums.get(b.currency) || 0) + n(pick(b)));
  const parts = [...sums].filter(([, sum]) => Math.abs(sum) >= 0.005).sort(([a], [b]) => a.localeCompare(b)).map(([code, sum]) => moneyText(Math.round(sum * 100) / 100, code));
  return parts.join(" + ") || moneyText(0, [...sums.keys()][0] || "usd");
}

// What can be paid out now: one line per affiliate and currency. Commission taken back after it was paid comes off first.
export const payableLines = (balances) => balances.filter((b) => b.payable > 0.004).sort((a, b) => a.currency.localeCompare(b.currency) || b.payable - a.payable);

// What an order still earns after refunds. The database does the same in events.affiliate_settle; this one explains it on screen.
export function commissionAfterRefund({ gross, total, refunded = 0, closed = false, decimals = 2 }) {
  if (closed || (n(total) > 0 && n(refunded) >= n(total))) return 0;
  const unit = 10 ** decimals;
  return n(total) > 0 ? Math.round(n(gross) * (1 - n(refunded) / n(total)) * unit + 1e-9) / unit : n(gross);
}

export const PAYOUT_ERRORS = {
  not_found: "That wasn't found. Reload the page.",
  nothing_approved: "Nothing is approved for this affiliate in that currency. Approve commissions first.",
  nothing_due: "Refunds took back as much as is approved, so there's nothing to pay.",
  wrong_state: "This payout has already moved on. Reload the page.",
  already_recovered: "Some of this payout has already been taken off a later one, so it can't be marked as failed.",
};
