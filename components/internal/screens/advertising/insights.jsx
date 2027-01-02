"use client";

import React, { useEffect, useMemo, useState } from "react";
import { LoadingArea } from "@geiger/ui";

import { DataTable, LoadError, ScreenHeader, SectionCard, StatsBar, StatusPill, Toolbar, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { useProject } from "@/context/project-context";
import { adAccounts, adCampaigns, addLinks, addUp, linkStats, totalsSince } from "@/lib/supabase/advertising";
import { AD_PLATFORMS, compactNumber, ctr, LIVE_STATUS_MAP, money, moneyList, PLATFORM_LABEL } from "./constants";
import { LinksPanel } from "./links_panel";

const RANGES = [{ value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }];
const RIGHT = { align: "right", className: "text-right tabular-nums text-text-secondary" };

// Real figures only: clicks and orders through tracked links, and what the connected accounts report.
export function InsightsScreen() {
  const { projectId } = useProject();
  const [days, setDays] = useState("30");
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);

  useEffect(() => {
    let alive = true;
    Promise.all([adAccounts(projectId), adCampaigns(projectId), totalsSince(projectId, Number(days)), linkStats(projectId, Number(days))]).then(([accounts, campaigns, totals, links]) => {
      if (!alive) return;
      const ok = accounts && campaigns && totals && links;
      setState(ok ? { accounts, campaigns, totals, sales: addLinks(Object.values(links)) } : null);
      setLoadFailed(Boolean(projectId) && !ok);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, days, attempt, setLoadFailed]);

  const { spend, figures, rows } = useMemo(() => {
    const currencyOf = (platform) => state?.accounts.find((a) => a.kind === platform)?.info?.currency || "";
    const totals = state?.totals || [];
    return {
      spend: totals.reduce((t, r) => ({ ...t, [currencyOf(r.platform)]: (t[currencyOf(r.platform)] || 0) + r.spend }), {}),
      figures: addUp(totals),
      rows: totals.map((t) => ({ ...t, currency: currencyOf(t.platform), campaign: state.campaigns.find((c) => c.platform === t.platform && c.external_id === t.external_id) })).sort((a, b) => b.spend - a.spend),
    };
  }, [state]);

  const connected = state?.accounts.length > 0;
  const stats = state ? [
    { label: "Sales through links", value: moneyList(state.sales.revenue) || "0", footer: `${compactNumber(state.sales.orders)} orders, ${compactNumber(state.sales.registrations)} free sign-ups` },
    { label: "Link clicks", value: compactNumber(state.sales.clicks), footer: state.sales.clicks ? `${(((state.sales.orders + state.sales.registrations) / state.sales.clicks) * 100).toFixed(1)}% went on to book` : "None in this period" },
    { label: "Ad spend", value: connected ? moneyList(spend) || "0" : "–", footer: connected ? "From your connected accounts" : "Connect an ad account to see it" },
    { label: "Ad clicks", value: connected ? compactNumber(figures.clicks) : "–", footer: connected ? `${ctr(figures.impressions, figures.clicks)} of ${compactNumber(figures.impressions)} times shown` : "Connect an ad account to see it" },
  ] : [];

  return (
    <MainScreenWrapper>
      <ScreenHeader title="Insights" description="What your ads cost, and the orders your tracked links brought in." />
      <Toolbar><FilterDropdown value={days} onValueChange={setDays} options={RANGES} height="h-9" /></Toolbar>
      {loadFailed ? <LoadError what="your advertising results" onRetry={retryLoad} /> : loading || !state ? <LoadingArea panel label="Loading insights" /> : (
        <>
          <StatsBar stats={stats} />
          <LinksPanel days={Number(days)} />
          {connected ? (
            <SectionCard title="Campaigns in your ad accounts" description="As the platforms report them. Their own purchase counts often differ from your real orders.">
              <DataTable
                data={rows}
                getRowKey={(r) => `${r.platform}:${r.external_id}`}
                columns={[
                  { key: "name", header: "Campaign", render: (r) => <div className="min-w-0"><p className="truncate font-medium text-foreground">{r.campaign?.name || r.external_id}</p><p className="text-xs text-text-secondary">{PLATFORM_LABEL[r.platform]}</p></div> },
                  { key: "status", header: "Status", render: (r) => <StatusPill status={r.campaign?.status || "ended"} map={LIVE_STATUS_MAP} /> },
                  { key: "spend", header: "Spend", ...RIGHT, render: (r) => money(r.spend, r.currency) },
                  { key: "shown", header: "Shown", ...RIGHT, render: (r) => compactNumber(r.impressions) },
                  { key: "clicks", header: "Clicks", ...RIGHT, render: (r) => compactNumber(r.clicks) },
                  { key: "ctr", header: "CTR", ...RIGHT, render: (r) => ctr(r.impressions, r.clicks) },
                  { key: "conversions", header: "Purchases reported", ...RIGHT, render: (r) => compactNumber(r.conversions) },
                ]}
                empty={<p className="py-6 text-center text-sm text-text-secondary">No spend in this period.</p>}
              />
            </SectionCard>
          ) : <p className="text-sm text-text-secondary">Connect {AD_PLATFORMS.map((p) => p.label).join(" or ")} under Connections to see spend here.</p>}
        </>
      )}
    </MainScreenWrapper>
  );
}

export default InsightsScreen;
