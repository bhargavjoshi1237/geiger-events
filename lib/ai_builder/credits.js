const day = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric" });

export const wholeCredits = (amount) => Math.floor(Math.max(0, Number(amount) || 0)).toLocaleString("en-US");

// What one reply used: the number on its own, and in words. Nothing when it used nothing.
export function usedCredits(amount) {
  const used = Number(amount) || 0;
  if (used <= 0) return null;
  const value = Math.round(used * 10) / 10;
  if (value < 0.1) return { short: "<0.1", label: "Used under 0.1 credits" };
  const short = value.toLocaleString("en-US");
  return { short, label: `Used ${short} ${value === 1 ? "credit" : "credits"}` };
}

// Without a plan nobody knows what a full balance was, so the last hundred count down.
const FULL_AT_LEAST = 100;
// One message can use this much before it asks.
const LOW = 25;

// How full the balance is, from 0 to 1, and whether it is about to run out.
export function creditGauge({ allowance = 0, extra = 0, left = 0 }) {
  const have = Math.max(0, Number(left) || 0);
  return { share: Math.min(1, have / Math.max(allowance + extra, FULL_AT_LEAST)), low: have < LOW };
}

// Where the balance comes from, when there is a plan and not just one number.
export function creditRows(credits) {
  if (!(credits?.allowance > 0)) return [];
  const rows = [["Left in your plan", `${wholeCredits(credits.allowance - credits.used)} of ${wholeCredits(credits.allowance)}`]];
  if (credits.extra > 0) rows.push(["Extra credits", wholeCredits(credits.extra)]);
  if (credits.resetsAt) rows.push(["Plan credits reset", day.format(new Date(credits.resetsAt))]);
  return rows;
}

// Buying happens in Geiger Dash, on the same site but outside this app's own path.
export const creditsPath = (organizationId) => `/org/${organizationId}/credits`;
