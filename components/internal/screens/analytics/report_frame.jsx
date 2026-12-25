"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, Download } from "lucide-react";
import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { EmptyState, LoadError, ScreenHeader, SectionCard } from "@/components/internal/shared/screen_kit";
import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { useProject } from "@/context/project-context";
import { count, moneyList } from "@/lib/analytics/figures";
import { listReportEvents } from "@/lib/supabase/analytics";
import { EChart } from "./echart";
import { downloadCsv } from "./theme";

export const RANGE_OPTIONS = [
  { value: "all", label: "All time" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last 12 months" },
];

// Loads one report and keeps the last figures on screen while a new choice loads: { data, failed, loading, retry }.
export function useReport(load, deps, { everyMs = 0 } = {}) {
  const [state, setState] = useState({ key: null, data: undefined, failed: false });
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([...deps, attempt]);
  useEffect(() => {
    let alive = true;
    const read = () =>
      load().then((data) => {
        // A live figure that misses one refresh stays; only a first read that fails is an error.
        if (alive) setState((s) => (data === null ? (everyMs && s.data ? { ...s, key } : { key, data: undefined, failed: true }) : { key, data, failed: false }));
      });
    read();
    const timer = everyMs ? setInterval(read, everyMs) : null;
    return () => {
      alive = false;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, everyMs]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { data: state.data, failed: state.failed && state.key === key, loading: state.key !== key, retry };
}

// The event and period picked at the top of a report.
export function useReportFilters({ range: first = "all" } = {}) {
  const { projectId } = useProject();
  const [event, setEvent] = useState("all");
  const [range, setRange] = useState(first);
  const [events, setEvents] = useState([]);
  useEffect(() => {
    let alive = true;
    if (projectId) listReportEvents(projectId).then((rows) => alive && setEvents(rows));
    return () => {
      alive = false;
    };
  }, [projectId]);
  const eventOptions = useMemo(() => [{ value: "all", label: "All events" }, ...events.map((e) => ({ value: e.id, label: e.name }))], [events]);
  return { projectId, event, setEvent, range, setRange, eventOptions, days: range === "all" ? null : Number(range), replayKey: `${event}|${range}` };
}

// Charts of money show one currency at a time; the picker only appears when there is a choice.
export function useCurrency(list) {
  const [picked, setPicked] = useState("");
  const codes = (list || []).map((m) => m.currency);
  const currency = codes.includes(picked) ? picked : codes[0] || "usd";
  const picker = codes.length > 1 ? <FilterDropdown value={currency} onValueChange={setPicked} options={codes.map((c) => ({ value: c, label: c.toUpperCase() }))} /> : null;
  return { currency, picker };
}

export function ReportHeader({ title, description, filters, withEvent = true, withRange = true, ranges = RANGE_OPTIONS, extra = null, exportName, exportRows }) {
  return (
    <ScreenHeader
      title={title}
      description={description}
      actions={
        <>
          {filters && withEvent ? <FilterDropdown value={filters.event} onValueChange={filters.setEvent} options={filters.eventOptions} height="h-9" /> : null}
          {filters && withRange ? <FilterDropdown value={filters.range} onValueChange={filters.setRange} options={ranges} height="h-9" /> : null}
          {extra}
          {exportName ? (
            <Button
              variant="outline"
              disabled={!exportRows?.length}
              onClick={() => downloadCsv(exportName, exportRows)}
              className="h-9 border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          ) : null}
        </>
      }
    />
  );
}

// The page around a report: its header, then loading, a failed read, an honest empty state, or the figures.
export function ReportScreen({ header, report, what, empty = false, icon = BarChart3, emptyTitle = "Nothing to show yet", emptyText, children }) {
  let body = children;
  if (report.failed) body = <LoadError what={what} onRetry={report.retry} />;
  else if (report.data === undefined) {
    body = (
      <div className="flex min-h-80 items-center justify-center rounded-xl border border-border bg-surface-subtle" role="status" aria-label={`Loading ${what}`}>
        <LogoLoading size={48} />
      </div>
    );
  } else if (empty) {
    body = (
      <div className="rounded-xl border border-border bg-surface-subtle">
        <EmptyState icon={icon} title={emptyTitle} description={emptyText} />
      </div>
    );
  }
  return (
    <MainScreenWrapper>
      {header}
      {body}
    </MainScreenWrapper>
  );
}

export function ChartCard({ title, description, action, option, height = 320, replayKey, empty = "" }) {
  return (
    <SectionCard title={title} description={description} action={action}>
      {empty ? <p className="flex items-center justify-center text-center text-sm text-text-secondary" style={{ minHeight: Math.min(height, 160) }}>{empty}</p> : <EChart option={option} height={height} replayKey={replayKey} label={title} />}
    </SectionCard>
  );
}

export function Note({ children }) {
  return <p className="rounded-xl border border-border bg-surface-subtle px-4 py-3 text-sm text-text-secondary">{children}</p>;
}

// Orders paid with test cards are in the figures, as on the Orders screen, so the screen says so.
export function TestNote({ test }) {
  if (!test?.orders) return null;
  return (
    <Note>
      {count(test.orders)} of these orders {test.orders === 1 ? "was" : "were"} paid with test cards{test.money?.length ? ` (${moneyList(test.money, "gross")})` : ""}. They count here and on the Orders screen, but no real money moved.
    </Note>
  );
}

// A share as a bar with its number, for tables.
export function ShareBar({ value }) {
  if (value === null || value === undefined) return <span className="text-xs text-text-tertiary">–</span>;
  const pct = Math.round(value);
  return (
    <div className="flex min-w-32 items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-strong">
        <div className="h-full rounded-full bg-foreground dark:bg-[#ededed]" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      </div>
      <span className="text-xs tabular-nums text-text-secondary">{pct}%</span>
    </div>
  );
}

const RIGHT = "text-right tabular-nums text-muted-foreground";
export const nameCell = (header, pick = (r) => r.name) => ({ key: "name", header, render: (r) => <span className="font-medium text-foreground">{pick(r)}</span> });
export const numberCell = (key, header, pick = (r) => count(r[key])) => ({ key, header, align: "right", className: RIGHT, render: pick });
export const strongCell = (key, header, pick) => ({ key, header, align: "right", className: "text-right tabular-nums", render: (r) => <span className="font-semibold text-foreground">{pick(r)}</span> });
