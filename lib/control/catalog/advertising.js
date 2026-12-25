import { c, nameField, options, statusField, statuses } from "./builders.js";

// Advertising records (events.advertising_records), ported from components/internal/screens/advertising/modules.jsx.
// Platforms and statuses mirror advertising/constants.js; Connections and Insights are bespoke screens, not records.

const SOURCE = "components/internal/screens/advertising/modules.jsx";
const PLATFORMS = [
  { value: "meta_ads", label: "Meta Ads" },
  { value: "google_ads", label: "Google Ads" },
  { value: "other", label: "Somewhere else" },
];

export const ADVERTISING_MODULES = [
  {
    id: "advertising.campaign",
    store: "advertising",
    module: "campaign",
    section: "advertising",
    title: "Ad Campaigns",
    singular: "Campaign",
    icon: "megaphone",
    description: "Each ad campaign with your notes on it. Tracked links, sales and the connected account's figures are on the dashboard.",
    createLabel: "New campaign",
    statuses: statuses({ Active: { variant: "success" }, Paused: { variant: "warning" }, Draft: { variant: "neutral" }, Ended: { variant: "outline" } }),
    defaults: {
      status: "Draft",
      config: { platform: "meta_ads", externalId: "", objective: "Sales", spend: 0, impressions: 0, clicks: 0, conversions: 0, startDate: "", endDate: "", notes: "" },
    },
    summary: ["platform", "objective"],
    create: ["name", "platform", "objective", "status"],
    panels: [
      {
        title: "Campaign",
        fields: [
          nameField("Campaign name", "e.g. Summer Festival — Awareness"),
          statusField(),
          c("platform", "Platform", "select", { options: PLATFORMS }),
          c("objective", "Objective", "select", { options: options(["Awareness", "Traffic", "Leads", "Sales", "App installs"]) }),
          c("startDate", "Start date", "text", { placeholder: "e.g. 2026-07-01" }),
          c("endDate", "End date", "text", { placeholder: "e.g. 2026-07-31" }),
        ],
      },
      {
        title: "Spend & clicks",
        description: "Type these in when the ad account isn't connected. Once it is, the dashboard shows the account's own figures instead.",
        fields: [
          c("spend", "Spend", "number", { placeholder: "e.g. 1200", min: 0 }),
          c("impressions", "Impressions", "number", { placeholder: "e.g. 45000", min: 0 }),
          c("clicks", "Clicks", "number", { placeholder: "e.g. 1800", min: 0 }),
          c("conversions", "Conversions", "number", { placeholder: "e.g. 120", min: 0 }),
        ],
      },
      { title: "Notes", fields: [c("notes", "Notes", "textarea", { placeholder: "Targeting, creative direction, learnings…" })] },
    ],
    source: SOURCE,
  },
  {
    id: "advertising.budget",
    store: "advertising",
    module: "budget",
    section: "advertising",
    title: "Budgets",
    singular: "Budget",
    icon: "wallet",
    description: "What you plan to spend on ads. A budget here never stops an ad: set the limit in the ad account for that.",
    createLabel: "New budget",
    statuses: statuses({ Active: { variant: "success" }, Paused: { variant: "warning" }, Depleted: { variant: "danger" } }),
    defaults: { status: "Active", config: { platform: "meta_ads", externalId: "", campaign: "", amount: 0, spent: 0, period: "Monthly", notes: "" } },
    summary: ["platform", "period"],
    create: ["name", "platform", "amount", "status"],
    panels: [
      {
        title: "Budget",
        fields: [
          nameField("Budget name", "e.g. July — Google Ads"),
          statusField(),
          c("platform", "Platform", "select", { options: PLATFORMS }),
          c("campaign", "Campaign", "text", { placeholder: "Which campaign this is for (optional)" }),
          c("amount", "Amount", "number", { placeholder: "e.g. 2000", min: 0 }),
          c("spent", "Spent so far", "number", { placeholder: "e.g. 850", min: 0, hint: "Used while the ad account isn't connected." }),
          c("period", "Period", "select", { options: options(["Daily", "Weekly", "Monthly", "Lifetime"]) }),
        ],
      },
      { title: "Notes", fields: [c("notes", "Notes", "textarea", { placeholder: "Pacing rules, cap reasoning…" })] },
    ],
    source: SOURCE,
  },
];
