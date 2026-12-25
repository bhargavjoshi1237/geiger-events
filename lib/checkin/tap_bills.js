// What guests owe for taps at paid readers. Pure. Amounts are in the smallest unit, and two currencies are never added together.

// One bill per guest and currency, biggest debt first.
export function summarizeBills(taps) {
  const bills = new Map();
  for (const t of taps || []) {
    const key = `${t.registrationId || t.orderId || t.nfcUid || t.id}|${t.currency}`;
    const bill = bills.get(key) || { key, registrationId: t.registrationId, name: t.attendeeName || t.nfcUid || "Unknown", uid: t.nfcUid || "", currency: t.currency, pendingCents: 0, settledCents: 0, taps: 0 };
    bill.taps += 1;
    if (t.status === "pending") bill.pendingCents += t.amountCents;
    if (t.status === "settled") bill.settledCents += t.amountCents;
    bills.set(key, bill);
  }
  return [...bills.values()].sort((a, b) => b.pendingCents - a.pendingCents);
}

// "$5.00 + €3.00" for one field of the bills; `format` is (cents, currency) => text.
export function billTotal(bills, field, format, fallback = "usd") {
  const sums = new Map();
  for (const b of bills) if (b[field]) sums.set(b.currency, (sums.get(b.currency) || 0) + b[field]);
  return sums.size ? [...sums].map(([currency, cents]) => format(cents, currency)).join(" + ") : format(0, bills[0]?.currency || fallback);
}
