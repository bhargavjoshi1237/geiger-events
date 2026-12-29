const day = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric" });

export const wholeCredits = (amount) => Math.floor(Math.max(0, Number(amount) || 0)).toLocaleString("en-US");

// The rows of the balance menu, from the state the gateway reports.
export function creditRows(credits) {
  if (!credits) return [];
  const rows = [];
  if (credits.allowance > 0) rows.push(["Left in your plan", `${wholeCredits(credits.allowance - credits.used)} of ${wholeCredits(credits.allowance)}`]);
  if (credits.extra > 0 || !rows.length) rows.push([credits.allowance > 0 ? "Extra credits" : "Credits", wholeCredits(credits.extra)]);
  if (credits.allowance > 0 && credits.resetsAt) rows.push(["Plan credits reset", day.format(new Date(credits.resetsAt))]);
  return rows;
}

// Buying happens in Geiger Dash, on the same site but outside this app's own path.
export const creditsPath = (organizationId) => `/org/${organizationId}/credits`;
