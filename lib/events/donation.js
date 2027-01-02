
import { eventMoney } from "./money.js";

export const EMPTY_DONATION = {
  cause: "",
  suggestedAmounts: [5, 10, 25],
  allowCustom: true,
  minAmount: 1,
  prompt: "",
  required: false,
};

export function normalizeDonation(cfg) {
  const c = { ...EMPTY_DONATION, ...(cfg || {}) };
  return {
    ...c,
    suggestedAmounts: Array.isArray(c.suggestedAmounts)
      ? c.suggestedAmounts.map((n) => Number(n) || 0).filter((n) => n > 0)
      : [],
    allowCustom: c.allowCustom !== false,
    minAmount: Number(c.minAmount) || 0,
    required: !!c.required,
  };
}

export function donationEnabled(event) {
  return !!event?.ticketRules?.donation;
}

export function donationConfig(event) {
  return normalizeDonation(event?.donation);
}

// Why this donation can't be taken as entered, or "" when it's fine.
export function donationProblem(event, amount) {
  const { minAmount, required, allowCustom, suggestedAmounts } = donationConfig(event);
  const n = Number(amount) || 0;
  if (n <= 0) return required ? "Please add a donation to continue." : "";
  if (!allowCustom && suggestedAmounts.length) return suggestedAmounts.includes(n) ? "" : "Please choose one of the suggested donation amounts.";
  return n < minAmount ? `The smallest donation is ${eventMoney(event)(minAmount)}.` : "";
}
