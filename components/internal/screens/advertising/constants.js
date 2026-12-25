// Lookups and formatters for the Advertising screens.

// --- Platforms ---------------------------------------------------------------
export const AD_PLATFORMS = [
  { value: "meta_ads", label: "Meta Ads", blurb: "Facebook and Instagram.", manager: "Meta Ads Manager" },
  { value: "google_ads", label: "Google Ads", blurb: "Search, display and YouTube.", manager: "Google Ads" },
];
// Where else a campaign can run. These have no connection, so their spend is typed in.
const ELSEWHERE = [
  { value: "other", label: "Somewhere else" },
  { value: "google_adsense", label: "Google AdSense" },
  { value: "facebook_marketplace", label: "Facebook Marketplace" },
];

export const PLATFORM_OPTIONS = [...AD_PLATFORMS, ELSEWHERE[0]].map((p) => ({ value: p.value, label: p.label }));
export const PLATFORM_LABEL = Object.fromEntries([...AD_PLATFORMS, ...ELSEWHERE].map((p) => [p.value, p.label]));

// --- Status maps (status → StatusPill styling) -------------------------------

export const CAMPAIGN_STATUS_MAP = {
  Active: { label: "Active", variant: "success", dotClass: "bg-emerald-400" },
  Paused: { label: "Paused", variant: "warning", dotClass: "bg-amber-400" },
  Draft: { label: "Draft", variant: "neutral", dotClass: "bg-[#737373]" },
  Ended: { label: "Ended", variant: "outline", dotClass: "bg-[#525252]" },
};

export const BUDGET_STATUS_MAP = {
  Active: { label: "Active", variant: "success", dotClass: "bg-emerald-400" },
  Paused: { label: "Paused", variant: "warning", dotClass: "bg-amber-400" },
  Depleted: { label: "Depleted", variant: "danger", dotClass: "bg-red-400" },
};

export const LIVE_STATUS_MAP = {
  active: CAMPAIGN_STATUS_MAP.Active,
  paused: CAMPAIGN_STATUS_MAP.Paused,
  ended: CAMPAIGN_STATUS_MAP.Ended,
  other: { label: "Unknown", variant: "neutral", dotClass: "bg-[#737373]" },
};

// --- Option lists ------------------------------------------------------------

export const OBJECTIVE_VALUES = ["Awareness", "Traffic", "Leads", "Sales", "App installs"];
export const BUDGET_PERIOD_VALUES = ["Daily", "Weekly", "Monthly", "Lifetime"];

// --- Formatters --------------------------------------------------------------

export function money(value, code) {
  const n = Number(value) || 0;
  try {
    if (code) return n.toLocaleString("en-US", { style: "currency", currency: code, maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 });
  } catch {
    // An unknown code falls through to the plain number.
  }
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

// Several currencies are listed side by side, never added together.
export const moneyList = (byCurrency) => Object.entries(byCurrency || {}).map(([code, n]) => money(n, code)).join(" + ");

export function compactNumber(n) {
  return (Number(n) || 0).toLocaleString("en-US");
}

// Click-through rate from impressions/clicks.
export function ctr(impressions, clicks) {
  const imp = Number(impressions) || 0;
  const clk = Number(clicks) || 0;
  return imp > 0 ? `${((clk / imp) * 100).toFixed(1)}%` : "0.0%";
}
