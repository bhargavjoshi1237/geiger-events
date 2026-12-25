import { currencyExponent, normalizeCurrency } from "@geiger/pay";

// Paying in another currency at the organiser's own rate. The order keeps the event's currency; only the charge is converted. Pure.

const code = (value) => {
  try {
    return normalizeCurrency(String(value || ""));
  } catch {
    return "";
  }
};

export const eventCurrency = (event) => code(event?.payments?.currency) || "usd";

// The other currencies this event takes: [{ code, rate }], where rate is how much of it one unit of the event's currency buys.
export function buyerCurrencies(event) {
  const base = eventCurrency(event);
  const seen = new Set([base]);
  const out = [];
  for (const c of Array.isArray(event?.currencies) ? event.currencies : []) {
    const currency = code(c?.code);
    const rate = Number(c?.rate);
    if (!currency || seen.has(currency) || !(rate > 0)) continue;
    seen.add(currency);
    out.push({ code: currency, rate });
  }
  return out;
}

// What an amount in the event's smallest unit comes to in another currency's smallest unit.
export function convertMinor(amount, from, { code: to, rate }) {
  return Math.round(Number(((amount / 10 ** currencyExponent(from)) * rate * 10 ** currencyExponent(to)).toFixed(6)));
}

// The part of the charge a refund returns, worked from the running total so refunds of the whole order return the whole charge.
export function chargedShare({ charge, total, refundedBefore = 0, amount }) {
  if (!(total > 0)) return 0;
  const upTo = (n) => Math.round(Number(((charge * Math.min(total, Math.max(0, n))) / total).toFixed(6)));
  return upTo(refundedBefore + amount) - upTo(refundedBefore);
}
