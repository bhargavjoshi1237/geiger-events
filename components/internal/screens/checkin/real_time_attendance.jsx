"use client";

import React, { useMemo, useState } from "react";
import { Activity, RefreshCw, MapPin, Clock } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  DataTable,
  EmptyState,
  ScreenHeader,
  SearchInput,
  StatsBar,
  StatusPill,
  Toolbar,
  LoadError,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { ListPagination, usePagination } from "@/components/internal/shared/pagination";
import { useOptionalProject } from "@/context/project-context";
import { listEvents } from "@/lib/supabase/events";
import { checkinBoard } from "@/lib/supabase/checkin";
import { useReport } from "@/components/internal/screens/analytics/report_frame";
import { count, percent } from "@/lib/analytics/figures";
import { ATTENDANCE_STATUS_FILTER_OPTIONS, ATTENDANCE_STATUS_MAP, formatDate } from "./constants";

import { LogoLoading } from "@geiger/ui";
const REFRESH_MS = 15000;

async function loadBoard(projectId) {
  if (!projectId) return { events: [] };
  const [events, board] = await Promise.all([listEvents(projectId), checkinBoard(projectId)]);
  if (!events || !board) return null;
  const found = new Map(board.events.map((e) => [e.id, e]));
  return {
    events: events.filter((e) => found.has(e.id)).map((e) => {
      const { gates, sessions, ...n } = found.get(e.id);
      const names = new Map((e.checkinSessions?.sessions || []).map((s) => [s.id, s.name]));
      return { id: e.id, name: e.name, date: e.date, ...n, gates, sessions: sessions.map((s) => ({ ...s, name: names.get(s.id) || "Session" })) };
    }),
  };
}

export function RealTimeAttendanceScreen() {
  const projectId = useOptionalProject()?.projectId ?? null;
  const report = useReport(() => loadBoard(projectId), [projectId], { everyMs: REFRESH_MS });
  const events = useMemo(() => report.data?.events || [], [report.data]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events
      .filter((e) => (q ? e.name.toLowerCase().includes(q) : true))
      .filter((r) => {
        if (status === "live") return r.inside > 0;
        if (status === "idle") return r.arrived === 0;
        return true;
      })
      .sort((a, b) => b.inside - a.inside || b.arrived - a.arrived);
  }, [events, search, status]);

  // Every active filter joins the reset key, so changing one drops back to page 1.
  const pager = usePagination(rows, { resetKey: `${search}|${status}` });

  const stats = useMemo(() => {
    const total = (key, list = rows) => list.reduce((n, r) => n + r[key], 0);
    const started = rows.filter((r) => r.arrived > 0);
    return [
      { label: "Inside now", value: count(total("inside")), footer: "Arrivals, less anyone scanned out" },
      { label: "Live events", value: String(rows.filter((r) => r.inside > 0).length), footer: "With someone inside" },
      { label: "Arrived", value: percent(total("came", started), total("expected", started)) || "0%", footer: "Of expected guests, where doors have opened" },
    ];
  }, [rows]);

  const columns = [
    {
      key: "event",
      header: "Event",
      className: "w-full",
      headClassName: "w-full",
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">{r.name}</p>
          <p className="mt-0.5 text-xs text-text-secondary">{formatDate(r.date)}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      className: "whitespace-nowrap",
      headClassName: "whitespace-nowrap",
      render: (r) => (
        <StatusPill status={r.inside > 0 ? "live" : r.arrived > 0 ? "over" : "idle"} map={ATTENDANCE_STATUS_MAP} />
      ),
    },
    {
      key: "inside",
      header: "Inside now",
      align: "right",
      className: "whitespace-nowrap text-right font-semibold tabular-nums",
      headClassName: "whitespace-nowrap",
      render: (r) => count(r.inside),
    },
    {
      key: "arrival",
      header: "Arrived",
      className: "whitespace-nowrap",
      headClassName: "whitespace-nowrap",
      render: (r) => (
        <div className="flex items-center gap-2">
          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-strong">
            <div className="h-full rounded-full bg-emerald-400 transition-[width]" style={{ width: percent(Math.min(r.came, r.expected), r.expected) || "0%" }} />
          </div>
          <span className="text-xs tabular-nums text-text-secondary">
            {count(r.came)} of {count(r.expected)}
            {r.arrived > r.came ? `, plus ${count(r.arrived - r.came)} not on the list` : ""}
          </span>
        </div>
      ),
    },
    {
      key: "breakdown",
      header: "Gates & sessions",
      render: (r) =>
        r.gates.length || r.sessions.length ? (
          <div className="flex flex-wrap gap-1.5">
            {r.gates.map(({ name, people }) => (
              <span
                key={`g-${name}`}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-card px-2 py-0.5 text-[11px] text-text-secondary"
              >
                <MapPin className="h-3 w-3 text-text-tertiary" />
                {name} <span className="font-medium text-foreground tabular-nums">{count(people)}</span>
              </span>
            ))}
            {r.sessions.map(({ id, name, people }) => (
              <span
                key={`s-${id}`}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-card px-2 py-0.5 text-[11px] text-text-secondary"
              >
                <Clock className="h-3 w-3 text-text-tertiary" />
                {name} <span className="font-medium text-foreground tabular-nums">{count(people)}</span>
              </span>
            ))}
          </div>
        ) : (
          <span className="text-xs text-text-tertiary">—</span>
        ),
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Real-time Attendance"
        description="Who has arrived and who is inside at each event. Updates every 15 seconds."
        actions={
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            disabled={report.loading}
            onClick={report.retry}
          >
            <RefreshCw className={report.loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            Refresh
          </Button>
        }
      />

      <StatsBar stats={stats} columns={3} />

      <Toolbar>
        <FilterDropdown
          value={status}
          onValueChange={setStatus}
          options={ATTENDANCE_STATUS_FILTER_OPTIONS}
          height="h-9"
        />
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search events…"
        />
      </Toolbar>

      {report.failed ? (
        <LoadError what="attendance" onRetry={report.retry} />
      ) : !report.data ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-subtle px-6 py-16 text-sm text-text-secondary">
          <LogoLoading size={40} label="Loading attendance" />
        </div>
      ) : (
        <div className="space-y-5">
          <DataTable
            columns={columns}
            data={pager.pageItems}
            getRowKey={(r) => r.id}
            empty={
              <div className="rounded-xl border border-border bg-surface-subtle">
                <EmptyState
                  icon={Activity}
                  title={events.length ? "No events match your filters" : "No events yet"}
                  description={
                    events.length
                      ? "Try clearing the search or status filter."
                      : "Once you create events and staff start scanning, live counts appear here."
                  }
                  action={
                    events.length ? (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setSearch("");
                          setStatus("all");
                        }}
                      >
                        Clear Filters
                      </Button>
                    ) : null
                  }
                />
              </div>
            }
          />
          <ListPagination {...pager} itemLabel="events" />
        </div>
      )}
    </MainScreenWrapper>
  );
}

export default RealTimeAttendanceScreen;
