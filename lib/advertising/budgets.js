// Budget periods and what counts towards one. Pure; shared by the screen and the hourly check. Days are UTC.

export function periodStart(period, now = new Date()) {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (period === "Lifetime") return null;
  if (period === "Weekly") day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  if (period !== "Weekly" && period !== "Daily") day.setUTCDate(1);
  return day.toISOString().slice(0, 10);
}

// Spend in the period: one campaign when the budget names one, otherwise the whole platform.
export const budgetTarget = (budget, totals) => totals
  .filter((t) => t.platform === budget.config?.platform && (!budget.config?.externalId || t.external_id === budget.config.externalId))
  .reduce((sum, t) => sum + Number(t.spend), 0);
