import { fromMinorUnits } from "@geiger/pay";

// Stripe's own objects made small enough for the Payouts and Payment Methods screens. Pure.

const money = (list) => (list || []).map((b) => ({ amount: fromMinorUnits(b.amount, b.currency), currency: b.currency }));
const iso = (seconds) => (seconds ? new Date(seconds * 1000).toISOString() : null);

export const balanceView = (balance) => ({ available: money(balance?.available), pending: money(balance?.pending) });

export function payoutView(payout) {
  const to = payout.destination && typeof payout.destination === "object" ? payout.destination : null;
  return {
    id: payout.id,
    amount: fromMinorUnits(payout.amount, payout.currency),
    currency: payout.currency,
    status: payout.status,
    createdAt: iso(payout.created),
    arrivesAt: iso(payout.arrival_date),
    to: to ? [to.bank_name || to.brand, to.last4 ? `•••• ${to.last4}` : ""].filter(Boolean).join(" ") : "",
    problem: payout.failure_message || "",
  };
}

const DAYS = { 1: "1st", 2: "2nd", 3: "3rd", 21: "21st", 22: "22nd", 23: "23rd", 31: "31st" };
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// "Every Friday", from the account's payout schedule; empty when Stripe doesn't say.
export function scheduleText(schedule) {
  if (!schedule?.interval) return "";
  if (schedule.interval === "manual") return "Only when you ask Stripe for one";
  if (schedule.interval === "weekly") {
    const days = schedule.weekly_payout_days?.length ? schedule.weekly_payout_days : [schedule.weekly_anchor].filter(Boolean);
    return days.length ? `Every ${days.map(upper).join(" and ")}` : "Every week";
  }
  if (schedule.interval === "monthly") {
    const days = schedule.monthly_payout_days?.length ? schedule.monthly_payout_days : [schedule.monthly_anchor].filter(Boolean);
    return days.length ? `Every month on the ${days.map((d) => DAYS[d] || `${d}th`).join(" and ")}` : "Every month";
  }
  return "Every day";
}

const NAMES = {
  card: "Cards",
  apple_pay: "Apple Pay",
  google_pay: "Google Pay",
  link: "Link",
  paypal: "PayPal",
  klarna: "Klarna",
  afterpay_clearpay: "Afterpay / Clearpay",
  affirm: "Affirm",
  amazon_pay: "Amazon Pay",
  cashapp: "Cash App Pay",
  revolut_pay: "Revolut Pay",
  us_bank_account: "US bank debit",
  sepa_debit: "SEPA Direct Debit",
  bacs_debit: "Bacs Direct Debit",
  au_becs_debit: "BECS Direct Debit",
  acss_debit: "Canadian pre-authorised debit",
  eps: "EPS",
  ideal: "iDEAL",
  p24: "Przelewy24",
  blik: "BLIK",
  wechat_pay: "WeChat Pay",
};
const nameOf = (key) => NAMES[key] || key.split("_").map(upper).join(" ");

// Which methods Stripe offers buyers at checkout. An account can hold several lists; the default one made for this platform counts, then the account's own.
export function methodsView(configurations) {
  const active = (configurations || []).filter((c) => c.active !== false);
  const used = active.find((c) => c.application && c.is_default) || active.find((c) => c.is_default) || active[0];
  if (!used) return [];
  return Object.entries(used)
    .filter(([, value]) => value && typeof value === "object" && value.display_preference)
    .map(([key, value]) => ({ key, name: nameOf(key), on: Boolean(value.available) && value.display_preference.value === "on" }))
    .sort((a, b) => Number(b.on) - Number(a.on) || a.name.localeCompare(b.name));
}
