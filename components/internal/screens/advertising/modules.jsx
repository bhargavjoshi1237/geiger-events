"use client";

import React from "react";
import { BarChart3, FileText, Link2, Megaphone, Wallet } from "lucide-react";

import { c, count, nameCol, nameField, optionsFrom, statusCol, statusField, statusFilter, textCol } from "@/components/internal/shared/records/builders";
import { FieldSection } from "@/components/internal/shared/records/record_fields";
import { StatusPill } from "@/components/internal/shared/screen_kit";
import { BUDGET_PERIOD_VALUES, BUDGET_STATUS_MAP, CAMPAIGN_STATUS_MAP, compactNumber, LIVE_STATUS_MAP, money, moneyList, OBJECTIVE_VALUES, PLATFORM_LABEL, PLATFORM_OPTIONS } from "./constants";
import { LinksPanel } from "./links_panel";
import { PlatformCampaignSelect, PlatformPanel } from "./platform_panel";

// Ad Campaigns and Budgets (events.advertising_records). Clicks and sales come from tracked links, spend from the connected account or typed in.

const platformFilter = { key: "platform", get: (r) => r.config?.platform, options: [{ value: "all", label: "All platforms" }, ...PLATFORM_OPTIONS] };
const RIGHT = { align: "right", className: "text-right tabular-nums text-text-secondary" };
const spendOf = (r) => (r.figures ? r.figures.spend : Number(r.config.spend) || 0);
const salesOf = (records) => records.reduce((all, r) => Object.entries(r.sales?.revenue || {}).reduce((t, [code, n]) => ({ ...t, [code]: (t[code] || 0) + n }), all), {});
// Typed-in spend has no currency, so it's listed apart from the accounts' own.
const spendBy = (records, amount) => records.reduce((t, r) => ({ ...t, [r.currency || ""]: (t[r.currency || ""] || 0) + amount(r) }), {});
const listMoney = (byCurrency) => moneyList(Object.fromEntries(Object.entries(byCurrency).filter(([, n]) => n))) || "0";

const PLATFORM_FIELD = c("platform", "Platform", "select", { options: PLATFORM_OPTIONS });

function BudgetFields({ record, patch }) {
  const { config } = record;
  return (
    <div className="space-y-6">
      <FieldSection
        bare
        values={record}
        onPatch={patch}
        fields={[
          nameField("Budget name"),
          statusField(BUDGET_STATUS_MAP),
          PLATFORM_FIELD,
          c("amount", "Amount", "number"),
          c("period", "Period", "select", { options: optionsFrom(BUDGET_PERIOD_VALUES) }),
          ...(record.connected ? [] : [c("campaign", "Campaign", "text"), c("spent", "Spent so far", "number", { hint: "Typed in by you, because this account isn't connected." })]),
        ]}
      />
      {record.connected ? <PlatformCampaignSelect platform={config.platform} value={config.externalId} onChange={(externalId) => patch({ config: { ...config, externalId } })} none="The whole account" hint="Leave it on the whole account to cap everything there." /> : null}
      <p className="text-sm text-text-secondary">{record.connected ? "Your team gets a notification at 80% and when it's spent. A budget here never stops an ad: set the limit in the ad account for that." : "Connect the account to have spend filled in and to be told when it runs out."}</p>
    </div>
  );
}

export const MODULES = {
  campaign: {
    key: "campaign",
    title: "Ad Campaigns",
    singular: "campaign",
    icon: Megaphone,
    description: "Each campaign with what it costs and the ticket sales its links really brought in.",
    createLabel: "New campaign",
    searchPlaceholder: "Search campaigns…",
    search: (r) => `${r.name} ${r.config.objective || ""} ${PLATFORM_LABEL[r.config.platform] || ""}`,
    statusMap: CAMPAIGN_STATUS_MAP,
    filters: [statusFilter(CAMPAIGN_STATUS_MAP), platformFilter],
    columns: [
      nameCol((r) => [PLATFORM_LABEL[r.config.platform], r.config.objective].filter(Boolean).join(" · ")),
      { key: "status", header: "Status", render: (r) => (r.live ? <StatusPill status={r.live.status} map={LIVE_STATUS_MAP} /> : <StatusPill status={r.status} map={CAMPAIGN_STATUS_MAP} />) },
      textCol("spend", "Spend", (r) => `${money(spendOf(r), r.live ? r.currency : "")}${r.live || !spendOf(r) ? "" : " (typed in)"}`, RIGHT),
      textCol("visits", "Link clicks", (r) => compactNumber(r.sales?.clicks), RIGHT),
      textCol("orders", "Orders", (r) => compactNumber(r.sales?.orders), RIGHT),
      textCol("sales", "Sales", (r) => moneyList(r.sales?.revenue) || "0", RIGHT),
    ],
    stats: (records) => [
      { label: "Campaigns", value: String(records.length), footer: `${count(records, (r) => (r.live ? r.live.status === "active" : r.status === "Active"))} active` },
      { label: "Spend", value: listMoney(spendBy(records.map((r) => (r.live ? r : { ...r, currency: "" })), spendOf)), footer: "From accounts and typed in" },
      { label: "Orders", value: compactNumber(records.reduce((n, r) => n + (r.sales?.orders || 0), 0)), footer: "Through tracked links" },
      { label: "Sales", value: listMoney(salesOf(records)), footer: "Through tracked links" },
    ],
    defaults: { status: "Draft", config: { platform: "meta_ads", externalId: "", objective: "Sales", spend: 0, impressions: 0, clicks: 0, conversions: 0, startDate: "", endDate: "", notes: "" } },
    createFields: [nameField("Campaign name", "e.g. Summer festival"), PLATFORM_FIELD, c("objective", "Objective", "select", { options: optionsFrom(OBJECTIVE_VALUES) })],
    detail: {
      depth: "rich",
      nav: [
        {
          key: "campaign", label: "Campaign", icon: FileText, desc: "Your own notes about it. Nothing here changes the ad itself.",
          fields: [
            nameField("Campaign name"),
            statusField(CAMPAIGN_STATUS_MAP),
            PLATFORM_FIELD,
            c("objective", "Objective", "select", { options: optionsFrom(OBJECTIVE_VALUES) }),
            c("startDate", "Start date", "text", { placeholder: "2026-07-01" }),
            c("endDate", "End date", "text", { placeholder: "2026-07-31" }),
            c("notes", "Notes", "textarea"),
          ],
        },
        { key: "links", label: "Links & Sales", icon: Link2, desc: "Put these links in your ads to see which ones sell.", render: ({ record }) => <LinksPanel campaign={record} /> },
        { key: "figures", label: "Spend & Clicks", icon: BarChart3, desc: "From your connected ad account, or typed in by you.", render: ({ record, patch }) => <PlatformPanel record={record} patch={patch} /> },
      ],
    },
  },

  budget: {
    key: "budget",
    title: "Budgets",
    singular: "budget",
    icon: Wallet,
    description: "What you plan to spend on ads, against what the connected accounts report.",
    createLabel: "New budget",
    searchPlaceholder: "Search budgets…",
    search: (r) => `${r.name} ${r.config.campaign || ""} ${PLATFORM_LABEL[r.config.platform] || ""}`,
    statusMap: BUDGET_STATUS_MAP,
    filters: [statusFilter(BUDGET_STATUS_MAP), platformFilter],
    columns: [
      nameCol((r) => [PLATFORM_LABEL[r.config.platform], r.config.period].filter(Boolean).join(" · ")),
      textCol("amount", "Budget", (r) => money(r.config.amount, r.currency), RIGHT),
      textCol("spent", "Spent", (r) => `${money(r.spent, r.currency)}${r.connected || !r.spent ? "" : " (typed in)"}`, RIGHT),
      textCol("used", "Used", (r) => (Number(r.config.amount) > 0 ? `${Math.round((r.spent / Number(r.config.amount)) * 100)}%` : ""), RIGHT),
      statusCol(BUDGET_STATUS_MAP),
    ],
    stats: (records) => {
      const active = records.filter((r) => r.status === "Active");
      const over = count(active, (r) => Number(r.config.amount) > 0 && r.spent >= Number(r.config.amount));
      return [
        { label: "Budgets", value: String(records.length), footer: `${active.length} active` },
        { label: "Planned", value: listMoney(spendBy(active, (r) => Number(r.config.amount) || 0)), footer: "Active budgets, this period" },
        { label: "Spent", value: listMoney(spendBy(active, (r) => r.spent || 0)), footer: "This period" },
        { label: "Fully spent", value: String(over), footer: over ? "Check these" : "None" },
      ];
    },
    defaults: { status: "Active", config: { platform: "meta_ads", externalId: "", campaign: "", amount: 0, spent: 0, period: "Monthly", notes: "" } },
    createFields: [nameField("Budget name", "e.g. July"), PLATFORM_FIELD, c("amount", "Amount", "number"), c("period", "Period", "select", { options: optionsFrom(BUDGET_PERIOD_VALUES) })],
    detail: {
      depth: "rich",
      nav: [
        { key: "budget", label: "Budget", icon: Wallet, desc: "How much, and for what.", render: (props) => <BudgetFields {...props} /> },
        { key: "notes", label: "Notes", icon: FileText, desc: "Anything your team should know.", fields: [c("notes", "Notes", "textarea")] },
      ],
    },
  },
};
