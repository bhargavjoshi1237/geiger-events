// Taxes the organiser enters. Every amount is a whole number of the currency's smallest unit, so checkout, order and refund round alike. Pure.

// Percentages are kept to three decimals (8.875%) and worked as whole numbers.
const SCALE = 1000;
const HUNDRED = 100 * SCALE;

export const TAX_PARTS = ["tickets", "addons"];

export const EMPTY_TAX_RATE = { id: "", name: "", percent: 0, tickets: true, addons: true, memberships: false };

export const defaultTaxConfig = () => ({
  enabled: false,
  inclusive: false,
  taxNumber: "",
  rates: [],
  // An event listed here uses only these rates; an empty list means no tax.
  byEvent: {},
});

export function normalizeRate(rate) {
  const r = { ...EMPTY_TAX_RATE, ...(rate || {}) };
  const percent = Math.round((Number(r.percent) || 0) * SCALE) / SCALE;
  return { ...r, name: String(r.name || "").trim() || "Tax", percent: Math.max(0, Math.min(100, percent)) };
}

// Why these rates can't be saved, or "".
export function taxProblem(config) {
  const rates = config?.rates || [];
  if (config?.enabled && !rates.length) return "Add at least one tax rate.";
  for (const rate of rates) {
    if (!String(rate?.name || "").trim()) return "Give every tax rate a name.";
    const percent = Number(rate?.percent);
    if (!Number.isFinite(percent) || percent <= 0 || percent > 100) return `${rate.name} needs a percentage between 0 and 100.`;
    if (!rate.tickets && !rate.addons && !rate.memberships) return `Choose what ${rate.name} applies to.`;
  }
  return "";
}

// The rates in force for an event. `rateIds` is the event's own choice, when it made one.
export function taxFor(config, rateIds = null) {
  if (!config?.enabled) return { inclusive: false, taxNumber: "", rates: [] };
  const all = (Array.isArray(config.rates) ? config.rates : []).map(normalizeRate).filter((r) => r.percent > 0);
  const rates = Array.isArray(rateIds) ? all.filter((r) => rateIds.map(String).includes(String(r.id))) : all;
  return { inclusive: Boolean(config.inclusive), taxNumber: String(config.taxNumber || ""), rates };
}

const roundHalfUp = (value) => Math.floor(Number(value.toFixed(6)) + 0.5);

// Tax on what the buyer pays, after every discount. `parts` is { tickets, addons, memberships } in minor units.
// Each rate is rounded once, over the whole order. `added` is what goes on top of the price; it is 0 when prices already include tax.
export function computeTax(tax, parts) {
  const rates = tax?.rates || [];
  const lines = rates.map((rate) => {
    let base = 0;
    let amount = 0;
    for (const [part, value] of Object.entries(parts)) {
      if (!rate[part] || !(value > 0)) continue;
      const pct = rate.percent * SCALE;
      if (tax.inclusive) {
        const together = rates.reduce((sum, r) => sum + (r[part] ? r.percent * SCALE : 0), 0);
        amount += (value * pct) / (HUNDRED + together);
      } else {
        amount += (value * pct) / HUNDRED;
      }
      base += value;
    }
    return { id: rate.id, name: rate.name, percent: rate.percent, base, amount: roundHalfUp(amount) };
  });
  const charged = lines.filter((line) => line.base > 0);
  const amount = charged.reduce((sum, line) => sum + line.amount, 0);
  return { inclusive: Boolean(tax?.inclusive), lines: charged, amount, added: tax?.inclusive ? 0 : amount };
}

// Shares a whole amount over weights without losing a unit; the largest remainders get the odd ones.
export function shareOut(amount, weights) {
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (!(amount > 0) || total <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (amount * Math.max(0, w)) / total);
  const shares = exact.map((n) => Math.floor(Number(n.toFixed(6))));
  let left = amount - shares.reduce((sum, n) => sum + n, 0);
  const order = exact.map((n, i) => [n - shares[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    shares[i] += 1;
    left -= 1;
  }
  return shares;
}

// The tax inside a refund. Worked from the running total, so refunds that add up to the order return exactly the tax it charged.
export function taxInRefund({ tax, total, refundedBefore = 0, amount }) {
  if (!(tax > 0) || !(total > 0)) return 0;
  const upTo = (refunded) => roundHalfUp((tax * Math.min(total, Math.max(0, refunded))) / total);
  return upTo(refundedBefore + amount) - upTo(refundedBefore);
}

// "VAT 20%", for a line in checkout, on an order or on a receipt.
export const taxLabel = (line, inclusive = false) => `${inclusive ? "Includes " : ""}${line.name} ${line.percent}%`;
