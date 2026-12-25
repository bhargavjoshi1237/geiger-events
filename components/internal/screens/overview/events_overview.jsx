"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@geiger/ui/button";
import { Card, CardContent } from "@geiger/ui/card";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Gauge,
  RotateCcw,
  Ticket,
  TrendingUp,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@geiger/ui/dropdown-menu";
import {
  CartesianGrid,
  Label,
  LabelList,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  RadialBar,
  RadialBarChart,
  XAxis,
} from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@geiger/ui/chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@geiger/ui/table";
import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  EmptyState,
  RollingNumber,
  StatsBar,
  StatusPill,
  LoadError,
} from "@/components/internal/shared/screen_kit";
import { EVENT_STATUS_MAP } from "@/components/internal/screens/events/sample_data";
import FilterDropdown from "./filter_dropdown";
import { tabToSlug } from "@/lib/workspace/tabs";
import { cn } from "@/lib/utils";
import { useOptionalProject } from "@/context/project-context";
import { useReport } from "@/components/internal/screens/analytics/report_frame";
import { count, moneyList } from "@/lib/analytics/figures";
import { funnel, headline, sellThrough, showedUp, summary, ticketMix, topEvents, trendChoices, trendSeries, waiting } from "@/lib/analytics/overview";
import { loadReport } from "@/lib/supabase/analytics";

// Chart inks resolve per theme through CSS vars set on WidgetShell.
const CHART_THEME_VARS =
  "[--ov-ink:#18181b] [--ov-bg:#f9fafb] [--ov-grid:#e4e4e7] [--ov-tick:#71717a] [--ov-s2:#52525b] [--ov-s3:#a1a1aa] [--ov-s4:#d4d4d8] [--ov-s5:#e4e4e7] " +
  "dark:[--ov-ink:#ffffff] dark:[--ov-bg:#161616] dark:[--ov-grid:#2a2a2a] dark:[--ov-tick:#a3a3a3] dark:[--ov-s2:#d4d4d4] dark:[--ov-s3:#a3a3a3] dark:[--ov-s4:#737373] dark:[--ov-s5:#525252]";

const CHART_COLORS = {
  primary: "var(--ov-ink)",
  appBackground: "var(--ov-bg)",
};

const CHART_SERIES_COLORS = ["var(--ov-ink)", "var(--ov-s2)", "var(--ov-s3)", "var(--ov-s4)", "var(--ov-s5)"];

const URGENCY_ORDER = ["urgent", "soon", "routine"];

const URGENCY_LABELS = { urgent: "Urgent", soon: "Soon", routine: "Routine" };

const ATTENTION_TAB_TITLES = {
  refunds: "Refunds & Cancellations",
  disputes: "Disputes & Chargebacks",
  waitlist: "Waitlist",
  capacity: "Capacity Limits",
  drafts: "All Events",
};

function WidgetShell({ children, className, contentClassName }) {
  return (
    <Card
      className={cn(
        "bg-surface-subtle border-border text-foreground rounded-xl py-0 gap-0 overflow-hidden h-full",
        CHART_THEME_VARS,
        className,
      )}
    >
      <CardContent className={cn("p-4 h-full", contentClassName)}>{children}</CardContent>
    </Card>
  );
}

function WidgetHeader({ title, subtitle, action }) {
  return (
    <div className="flex w-full items-start justify-between gap-3">
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 className="text-base font-semibold text-foreground">{title}</h3>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </div>
      {action}
    </div>
  );
}

function RegistrationsTrendWidget({ pending, data: report }) {
  const [metric, setMetric] = useState("rsvps");
  const [eventScope, setEventScope] = useState([]);
  const events = report?.events || [];
  const choices = trendChoices(report);
  const selected = choices.find((o) => o.value === metric) || choices[0];
  const series = String(selected.value);
  const currency = series.split(":")[1];
  const data = useMemo(() => trendSeries(report, series, eventScope), [report, series, eventScope]);
  const hasLiveData = choices.some((c) => trendSeries(report, c.value, eventScope).some((w) => w.value > 0));
  const formatValue = (value) => (currency ? moneyList([{ currency, value }], "value") : count(value));
  const subtitle = `${selected.label} each week, over the last 12 weeks.`;

  const headerAction = (
    <div className="flex items-center gap-2">
      <EventScopeSelect events={events} selected={eventScope} onChange={setEventScope} />
      <FilterDropdown
        value={selected.value}
        onValueChange={setMetric}
        options={choices}
        height="h-9"
      />
    </div>
  );

  // While the fetch is in flight the series is all zeros, so the line sits flat
  // on the baseline and animates up when the real numbers land.
  if (!pending && !hasLiveData) {
    return (
      <WidgetShell contentClassName="flex flex-col">
        <WidgetHeader
          title="Registrations Over Time"
          subtitle={subtitle}
          action={headerAction}
        />
        <div className="mt-4 flex min-h-0 flex-1 items-center justify-center">
          <EmptyState
            icon={TrendingUp}
            title="Nothing in the last 12 weeks"
            description="Sign-ups and ticket sales show here by week."
          />
        </div>
      </WidgetShell>
    );
  }

  return (
    <WidgetShell contentClassName="flex flex-col">
      <WidgetHeader
        title="Registrations Over Time"
        subtitle={subtitle}
        action={headerAction}
      />
      <div className="mt-4 flex min-h-0 flex-1 items-center justify-center">
        <ChartContainer
          config={{ value: { label: selected.label, color: CHART_COLORS.primary } }}
          className="mx-auto h-full w-full"
        >
          <LineChart data={data} margin={{ top: 24, right: 16, left: 12, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--ov-grid)" strokeDasharray="3 3" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              tick={{ fill: "#737373", fontSize: 11 }}
            />
            <ChartTooltip
              cursor={false}
              content={
                <ChartTooltipContent
                  indicator="line"
                  hideLabel
                  formatter={(value) => (
                    <span className="font-medium tabular-nums text-foreground">
                      {formatValue(value)}
                    </span>
                  )}
                />
              }
            />
            <Line
              dataKey="value"
              type="monotone"
              stroke={CHART_COLORS.primary}
              strokeWidth={2}
              dot={{ fill: CHART_COLORS.primary, r: 3 }}
              activeDot={{ r: 5 }}
              isAnimationActive={true}
            >
              <LabelList
                dataKey="value"
                position="top"
                offset={10}
                className="fill-foreground dark:fill-[#ededed]"
                fontSize={11}
                formatter={formatValue}
              />
            </Line>
          </LineChart>
        </ChartContainer>
      </div>
    </WidgetShell>
  );
}

function TicketMixWidget({ pending, data: report }) {
  const mix = useMemo(() => ticketMix(report, []), [report]);

  const [selectedType, setSelectedType] = useState(null);
  const activeType = mix.some((item) => item.key === selectedType) ? selectedType : mix[0]?.key ?? null;

  const total = mix.reduce((sum, item) => sum + item.value, 0);
  const chartData = mix.map((item, index) => ({
    ...item,
    fill: CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length],
  }));
  const selectedIndex = Math.max(
    chartData.findIndex((item) => item.key === activeType),
    0,
  );
  const selectedItem = chartData[selectedIndex] || chartData[0];
  const typeOptions = mix.map((item) => ({ value: item.key, label: item.label }));
  const chartConfig = mix.reduce(
    (config, item, index) => ({
      ...config,
      [item.key]: {
        label: item.label,
        color: CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length],
      },
    }),
    {},
  );

  // A donut has no zero shape to draw, so while the fetch is in flight it holds
  // an empty ring on the same geometry the chart will occupy.
  if (pending && !mix.length) {
    return (
      <WidgetShell contentClassName="flex flex-col">
        <WidgetHeader title="Ticket Type Mix" subtitle="Distribution across ticket types." />
        <div className="relative mt-4 flex min-h-0 w-full flex-1 items-center justify-center">
          <div className="h-[156px] w-[156px] rounded-full border-[34px] border-border" />
          <div className="pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center">
            <span className="text-3xl font-bold leading-none text-foreground">0</span>
            <span className="mt-1 text-xs font-medium text-muted-foreground">0% share</span>
          </div>
        </div>
        <p className="mt-2 text-center text-xs text-text-secondary">0 of 0 tickets sold</p>
      </WidgetShell>
    );
  }

  if (!mix.length) {
    return (
      <WidgetShell contentClassName="flex flex-col">
        <WidgetHeader title="Ticket Type Mix" subtitle="Distribution across ticket types." />
        <div className="mt-4 flex min-h-0 flex-1 items-center justify-center">
          <EmptyState
            icon={Ticket}
            title="No ticket sales yet"
            description="Sell a ticket to see the mix by type."
          />
        </div>
      </WidgetShell>
    );
  }

  return (
    <WidgetShell contentClassName="flex flex-col">
      <WidgetHeader
        title="Ticket Type Mix"
        subtitle="Distribution across ticket types."
        action={
          <div className="flex items-center gap-2">
            <FilterDropdown
              value={activeType}
              onValueChange={setSelectedType}
              options={typeOptions}
              height="h-9"
            />
          </div>
        }
      />
      <div className="relative mt-4 flex min-h-0 w-full flex-1 items-center justify-center">
        <ChartContainer config={chartConfig} className="mx-auto h-[220px] w-[220px]">
          <PieChart>
            <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel nameKey="key" />} />
            <Pie
              data={chartData}
              dataKey="value"
              nameKey="key"
              cx="50%"
              cy="50%"
              innerRadius={44}
              outerRadius={78}
              activeIndex={selectedIndex}
              activeShape={{ outerRadius: 88 }}
              stroke={CHART_COLORS.appBackground}
              strokeWidth={2}
              isAnimationActive={true}
            />
          </PieChart>
        </ChartContainer>
        <div className="pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center">
          <span className="text-3xl font-bold leading-none text-foreground">{selectedItem?.value}</span>
          <span className="mt-1 text-xs font-medium text-muted-foreground">
            {total > 0 ? Math.round((selectedItem.value / total) * 100) : 0}% share
          </span>
        </div>
      </div>
      <p className="mt-2 text-center text-xs text-text-secondary">
        {selectedItem?.value.toLocaleString("en-US")} of {total.toLocaleString("en-US")} tickets sold
      </p>
    </WidgetShell>
  );
}

function FunnelWidget({ data }) {
  const stages = funnel(data);
  const top = stages[0]?.value || 0;
  const bottom = stages[stages.length - 1]?.value || 0;
  const overall = top > 0 ? Math.round((bottom / top) * 100) : 0;

  const chartData = stages.map((stage) => ({
    ...stage,
    share: top > 0 ? Math.round((stage.value / top) * 100) : 0,
  }));

  const chartConfig = {
    share: { label: "Share of top stage", color: CHART_COLORS.primary },
  };

  return (
    <WidgetShell contentClassName="flex flex-col">
      <WidgetHeader
        title="Registration Funnel"
        subtitle="Everyone who signed up, and how far they got."
        action={
          <div className="flex shrink-0 flex-col items-end">
            <span className="text-3xl font-bold leading-none text-foreground dark:text-white">{overall}%</span>
            <span className="mt-1 text-[11px] text-text-secondary">
              signed up → checked in
            </span>
          </div>
        }
      />
      <div className="mt-1 flex min-h-0 flex-1 items-center justify-center">
        <ChartContainer config={chartConfig} className="mx-auto aspect-square h-full max-h-[210px]">
          <RadarChart data={chartData} margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
            <ChartTooltip
              cursor={false}
              content={
                <ChartTooltipContent
                  hideLabel
                  nameKey="key"
                  formatter={(value, name, item) => (
                    <span className="flex w-full items-center justify-between gap-3">
                      <span className="text-muted-foreground">{item.payload.label}</span>
                      <span className="font-medium tabular-nums text-foreground">
                        {item.payload.value.toLocaleString("en-US")} · {item.payload.share}%
                      </span>
                    </span>
                  )}
                />
              }
            />
            <PolarGrid stroke="var(--ov-grid)" />
            <PolarAngleAxis dataKey="short" tick={{ fill: "var(--ov-tick)", fontSize: 11 }} />
            <Radar
              dataKey="share"
              stroke={CHART_COLORS.primary}
              strokeWidth={2}
              fill={CHART_COLORS.primary}
              fillOpacity={0.5}
              dot={{
                r: 4,
                fill: CHART_COLORS.primary,
                fillOpacity: 1,
                stroke: CHART_COLORS.appBackground,
                strokeWidth: 1.5,
              }}
              isAnimationActive={true}
            />
          </RadarChart>
        </ChartContainer>
      </div>
    </WidgetShell>
  );
}

function GaugeWidget({ title, subtitle, caption, data: report, compute }) {
  const [eventScope, setEventScope] = useState([]);
  const events = report?.events || [];
  const { pct, footnote } = useMemo(() => compute(report, eventScope), [compute, report, eventScope]);

  const clamped = Math.max(0, Math.min(100, pct));
  const endAngle = 90 - (clamped / 100) * 360;
  const data = [{ name: caption, value: clamped, fill: CHART_COLORS.primary }];

  return (
    <WidgetShell contentClassName="flex flex-col">
      <WidgetHeader
        title={title}
        subtitle={subtitle}
        action={
          <EventScopeSelect
            events={events}
            selected={eventScope}
            onChange={setEventScope}
          />
        }
      />
      <div className="mt-1 flex min-h-0 flex-1 items-center justify-center">
        <ChartContainer
          config={{ value: { label: caption, color: CHART_COLORS.primary } }}
          className="mx-auto aspect-square h-full max-h-[190px]"
        >
          <RadialBarChart
            data={data}
            startAngle={90}
            endAngle={endAngle}
            innerRadius={72}
            outerRadius={104}
          >
            <PolarGrid
              gridType="circle"
              radialLines={false}
              stroke="none"
              polarRadius={[78, 66]}
              className="first:fill-[#f4f4f5] last:fill-[#fafafa] dark:first:fill-[#202020] dark:last:fill-[#1a1a1a]"
            />
            <RadialBar dataKey="value" cornerRadius={8} isAnimationActive={true} />
            <PolarRadiusAxis tick={false} tickLine={false} axisLine={false}>
              <Label
                content={({ viewBox }) => {
                  if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                    return (
                      <text
                        x={viewBox.cx}
                        y={viewBox.cy}
                        textAnchor="middle"
                        dominantBaseline="middle"
                      >
                        <tspan
                          x={viewBox.cx}
                          y={viewBox.cy}
                          className="fill-foreground dark:fill-white text-3xl font-bold"
                        >
                          {clamped}%
                        </tspan>
                        <tspan
                          x={viewBox.cx}
                          y={(viewBox.cy || 0) + 22}
                          className="fill-muted-foreground text-xs font-medium"
                        >
                          {caption}
                        </tspan>
                      </text>
                    );
                  }
                }}
              />
            </PolarRadiusAxis>
          </RadialBarChart>
        </ChartContainer>
      </div>
      {footnote ? (
        <p className="mt-1 text-center text-xs text-text-secondary">{footnote}</p>
      ) : null}
    </WidgetShell>
  );
}

const TOP_EVENTS_SORT_OPTIONS = [
  { value: "revenue", label: "Net revenue" },
  { value: "sellthrough", label: "Sell-through" },
];

function TopEventsTable({ pending, data }) {
  const [sortBy, setSortBy] = useState("revenue");
  const [eventScope, setEventScope] = useState([]);
  const router = useRouter();
  const projectId = useOptionalProject()?.projectId ?? null;
  const events = data?.events || [];
  const several = (data?.money || []).length > 1;

  const openEvent = (eventId) =>
    projectId && router.push(`/project/${projectId}/allevents?event=${eventId}`);

  const sorted = useMemo(() => topEvents(data, eventScope, sortBy), [data, eventScope, sortBy]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <WidgetHeader
          title="Top Events"
          subtitle={several && sortBy === "revenue" ? "The five that earned most, ranked within each currency." : "The five that sold best."}
        />
        <div className="flex items-center gap-2">
          <EventScopeSelect
            events={events}
            selected={eventScope}
            onChange={setEventScope}
          />
          <FilterDropdown
            value={sortBy}
            onValueChange={setSortBy}
            options={TOP_EVENTS_SORT_OPTIONS}
            height="h-9"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-surface-card">
        {/* Mid-fetch the table keeps its header and no rows, rather than
            declaring the project has no events. */}
        {sorted.length === 0 && !pending ? (
          <EmptyState
            icon={CalendarDays}
            title="No events yet"
            description="Create an event to see it ranked here."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="border-border">
                <TableHead>Event</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-[180px]">Sell-through</TableHead>
                <TableHead className="text-right">Net revenue</TableHead>
                <TableHead className="text-right">Sold in 7 days</TableHead>
                <TableHead className="text-right"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sorted.map((event) => {
                return (
                  <TableRow key={event.id} className="border-border">
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <span className="font-medium text-foreground">{event.name}</span>
                        <p className="text-xs text-text-secondary">
                          {count(event.tickets)} {event.capacity > 0 ? `of ${count(event.capacity)} seats` : event.tickets === 1 ? "ticket" : "tickets"}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <StatusPill status={event.status} map={EVENT_STATUS_MAP} />
                    </TableCell>
                    <TableCell>
                      {event.pct ? <div className="w-[140px] space-y-1.5">
                        <div className="h-1.5 overflow-hidden rounded-full bg-surface-hover">
                          <div
                            className="h-full rounded-full bg-foreground dark:bg-[#ededed]"
                            style={{ width: `${Math.min(100, event.share * 100)}%` }}
                          />
                        </div>
                        <p className="text-xs text-text-secondary">{event.pct}</p>
                      </div> : <span className="text-xs text-text-tertiary">No capacity set</span>}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums text-foreground dark:text-white">
                      {event.revenue}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-text-secondary">{count(event.week)}</TableCell>
                    <TableCell className="text-right">
                      {projectId ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Open ${event.name}`}
                          className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
                          onClick={() => openEvent(event.id)}
                        >
                          <ArrowUpRight className="h-4 w-4" />
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}

function GeneralStatsCard({ items }) {
  const router = useRouter();
  const projectId = useOptionalProject()?.projectId ?? null;
  const sorted = [...items].sort(
    (a, b) => URGENCY_ORDER.indexOf(a.urgency) - URGENCY_ORDER.indexOf(b.urgency),
  );

  const hrefFor = (item) => {
    const title = ATTENTION_TAB_TITLES[item.key];
    return title && projectId
      ? `/project/${projectId}/${tabToSlug(title)}`
      : null;
  };

  return (
    <WidgetShell contentClassName="flex flex-col">
      <WidgetHeader
        title="Waiting for You"
        subtitle="What needs a decision across your events."
      />

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {sorted.map((item) => {
          const Icon = item.icon;
          const href = hrefFor(item);
          const rowProps = href
            ? { type: "button", onClick: () => router.push(href), tabIndex: 0 }
            : {};
          const RowTag = href ? "button" : "div";
          return (
            <RowTag
              key={item.key}
              {...rowProps}
              className={cn(
                "group flex items-center gap-3.5 rounded-xl p-3.5 text-left transition-colors",
                href && "cursor-pointer hover:bg-surface-card",
              )}
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-card text-muted-foreground">
                <Icon className="h-[18px] w-[18px]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-foreground">{item.label}</span>
                  {item.count ? <span className="shrink-0 rounded-md border border-border bg-surface-card px-1.5 py-0.5 text-[11px] font-medium text-text-secondary">
                    {URGENCY_LABELS[item.urgency]}
                  </span> : null}
                </div>
                <p className="mt-0.5 truncate text-xs text-text-secondary">{item.hint}</p>
              </div>
              <span className="shrink-0 text-xl font-bold tabular-nums text-foreground dark:text-white">{count(item.count)}</span>
              {href ? (
                <span className="shrink-0 inline-flex items-center gap-0.5 text-xs font-medium text-text-secondary transition-colors group-hover:text-foreground">
                  <ChevronRight className="h-3 w-3" />
                </span>
              ) : null}
            </RowTag>
          );
        })}
      </div>
    </WidgetShell>
  );
}

function EventScopeSelect({ events, selected, onChange }) {
  const all = selected.length === 0;
  const clip = (s) => (s.length > 5 ? `${s.slice(0, 5)}…` : s);
  const label = all
    ? "All"
    : selected.length === 1
      ? clip(events.find((e) => e.id === selected[0])?.name || "1 event")
      : `${selected.length} events`;

  const toggle = (id) =>
    onChange(
      selected.includes(id)
        ? selected.filter((x) => x !== id)
        : [...selected, id],
    );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className="h-9 gap-2 border-border bg-surface-card text-foreground hover:bg-surface-active"
          disabled={!events.length}
        >
          <CalendarDays className="h-4 w-4 text-muted-foreground" />
          <span className="max-w-[160px] truncate">{label}</span>
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-72 w-56 overflow-y-auto border-border bg-surface-subtle"
      >
        <DropdownMenuCheckboxItem
          checked={all}
          onCheckedChange={() => onChange([])}
          onSelect={(e) => e.preventDefault()}
        >
          All Events
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator className="bg-border" />
        {events.map((event) => (
          <DropdownMenuCheckboxItem
            key={event.id}
            checked={selected.includes(event.id)}
            onCheckedChange={() => toggle(event.id)}
            onSelect={(e) => e.preventDefault()}
          >
            <span className="truncate">{event.name || "Untitled event"}</span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function attentionItems(data) {
  const n = waiting(data);
  return [
    { key: "refunds", label: "Refund requests", hint: "Waiting for your decision", count: n.refunds, icon: RotateCcw, urgency: "urgent" },
    { key: "disputes", label: "Disputes", hint: "Need a response", count: n.disputes, icon: AlertTriangle, urgency: "urgent" },
    { key: "waitlist", label: "On the waitlist", hint: n.waitlistEvents ? `Across ${n.waitlistEvents} event${n.waitlistEvents === 1 ? "" : "s"}` : "Nobody is waiting", count: n.waitlist, icon: Clock, urgency: "soon" },
    { key: "capacity", label: "Events nearly full", hint: "90% sold or more", count: n.capacity, icon: Gauge, urgency: "soon" },
    { key: "drafts", label: "Drafts", hint: "Not published yet", count: n.drafts, icon: FileText, urgency: "routine" },
  ];
}

export function EventsOverviewScreen() {
  const projectCtx = useOptionalProject();
  const projectId = projectCtx?.projectId ?? null;
  const report = useReport(() => (projectId ? loadReport("overview", { projectId }) : Promise.resolve(undefined)), [projectId]);
  const data = report.data;

  // The page lays out at once with zeros and fills in; widgets are told while figures are still on their way.
  const pending = Boolean(projectCtx?.loading) || (Boolean(projectId) && !data);

  return (
    <MainScreenWrapper>
      <div className="mt-2">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="flex w-full items-center justify-center gap-3 text-center md:w-auto md:justify-start md:text-left">
              <h1 className="text-2xl font-bold text-foreground dark:text-white tracking-tight">Events Overview</h1>

            </div>
            <p className="mt-1 text-center text-sm text-muted-foreground md:text-left">
              Track registrations, ticket sales, check-ins, and revenue across all your events.
            </p>
          </div>
          <div className="w-full md:w-auto">
            <div className="flex w-full md:w-auto md:gap-0">
              {summary(data).map((stat, i, all) => {
                const last = i === all.length - 1;
                return (
                  <div
                    key={stat.label}
                    className={cn(
                      "flex flex-1 flex-col items-center md:flex-none",
                      i === 0 && "md:pr-8",
                      i > 0 && "border-l border-border",
                      i > 0 && !last && "md:px-8",
                      last && i > 0 && "md:pl-8",
                    )}
                  >
                    <span className="text-text-secondary text-[11px] uppercase tracking-wider font-medium">
                      {stat.label}
                    </span>

                    <RollingNumber
                      value={stat.value}
                      className="mt-0.5 text-2xl font-bold text-foreground dark:text-white"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {report.failed ? <LoadError what="your figures" onRetry={report.retry} /> : null}

      <StatsBar stats={headline(data)} />
      {data?.test ? (
        <p className="text-xs text-text-tertiary">
          Includes {count(data.test)} {data.test === 1 ? "order" : "orders"} paid with a test card or in demo mode.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="h-[360px] lg:col-span-2">
          <RegistrationsTrendWidget pending={pending} data={data} />
        </div>
        <div className="h-[360px]">
          <TicketMixWidget pending={pending} data={data} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="h-[300px]">
          <FunnelWidget data={data} />
        </div>
        <div className="h-[300px]">
          <GaugeWidget title="Sell-Through Rate" subtitle="Tickets sold against capacity." caption="Sold" data={data} compute={sellThrough} />
        </div>
        <div className="h-[300px]">
          <GaugeWidget title="Attendance Rate" subtitle="At events that have opened their doors." caption="Checked in" data={data} compute={showedUp} />
        </div>
      </div>

      <TopEventsTable pending={pending} data={data} />

      <GeneralStatsCard items={attentionItems(data)} />
    </MainScreenWrapper>
  );
}

export default EventsOverviewScreen;
