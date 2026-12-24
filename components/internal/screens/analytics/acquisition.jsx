"use client";

import React, { useMemo } from "react";
import { Filter, Mail, MessagesSquare, MousePointerClick } from "lucide-react";

import { DataTable, SectionCard, StatsBar } from "@/components/internal/shared/screen_kit";
import { STEP_WORD, change, count, moneyList, percent, timeline, timelineBy } from "@/lib/analytics/figures";
import { loadEmailReport, loadReport } from "@/lib/supabase/analytics";

import { bars, donut, heat, steps, trend } from "./charts";
import { ChartCard, Note, RANGE_OPTIONS, ReportHeader, ReportScreen, ShareBar, nameCell, numberCell, strongCell, useReport, useReportFilters } from "./report_frame";

const share = (part, of) => (Number(of) > 0 ? (100 * part) / of : null);
const longDate = (value) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const NO_VISITS = "Visits to your public event pages are counted from now on, and the first one shows here right away. Earlier visits weren't recorded.";

const DEVICES = { phone: "Phone", tablet: "Tablet", computer: "Computer" };
const deviceName = (x) => DEVICES[x.name] || "Unknown";

// Says from which day there is data; nothing before it was measured.
function Since({ since }) {
  if (!since) return null;
  return <Note>Visits have been counted since {longDate(since)}. No cookies are used and no IP address is stored, so one person on two devices or on two days counts twice.</Note>;
}

// ---------- Traffic & Sources ----------
export function TrafficScreen() {
  const filters = useReportFilters({ range: "30" });
  const { projectId, event, days, replayKey } = filters;
  const report = useReport(() => loadReport("visits", { projectId, eventId: event, days }), [projectId, event, days]);
  const d = report.data;
  const time = useMemo(() => timelineBy(d?.channels, "channel", "visits", { from: days ? d?.range.from : null, to: d?.range.to }), [d, days]);
  const timeOption = useMemo(() => trend({ labels: time.labels, lines: time.names.map((name) => ({ name, data: time.values[name], bar: true, stack: "visits" })) }), [time]);
  const channelOption = useMemo(() => {
    const sums = new Map();
    for (const s of d?.sources || []) sums.set(s.channel, (sums.get(s.channel) || 0) + s.visits);
    return donut({ rows: [...sums].map(([name, value]) => ({ name, value })), unit: "visits" });
  }, [d]);
  const sourceOption = useMemo(() => bars({ rows: (d?.sources || []).slice(0, 10).map((s) => ({ name: s.source, value: s.visits })), name: "visits" }), [d]);
  const deviceOption = useMemo(() => donut({ rows: (d?.devices || []).map((x) => ({ name: deviceName(x), value: x.visits })), unit: "visits" }), [d]);
  const countryOption = useMemo(() => {
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    const named = (code) => {
      try {
        return code ? names.of(code) : "Unknown";
      } catch {
        return "Unknown";
      }
    };
    return bars({ rows: (d?.countries || []).slice(0, 10).map((c) => ({ name: named(c.code), value: c.visits })), name: "visits" });
  }, [d]);
  const columns = [
    nameCell("Source", (r) => r.source),
    { key: "channel", header: "Channel", render: (r) => <span className="text-muted-foreground">{r.channel}</span> },
    numberCell("visits", "Visits"),
    numberCell("done", "Booked"),
    { key: "rate", header: "Share that booked", render: (r) => <ShareBar value={share(r.done, r.visits)} /> },
    strongCell("money", "Net sales", (r) => moneyList(r.money, "net")),
  ];
  return (
    <ReportScreen
      report={report}
      what="your traffic"
      icon={MousePointerClick}
      empty={!d?.visits}
      emptyTitle="No visits yet"
      emptyText={d?.since && (days || event !== "all") ? "Nobody visited in this choice. Try all events or a longer period." : NO_VISITS}
      header={
        <ReportHeader
          title="Traffic & Sources"
          description="Who visits your public event pages, and where they came from."
          filters={filters}
          exportName="traffic-sources.csv"
          exportRows={(d?.sources || []).map((s) => ({ Source: s.source, Channel: s.channel, Visits: s.visits, Visitors: s.visitors, "Page views": s.views, "Opened checkout": s.checkout, Booked: s.done, "Net sales": moneyList(s.money, "net") }))}
        />
      }
    >
      {d ? (
        <>
          <StatsBar
            stats={[
              { label: "Visits", value: count(d.visits), ...change(d.visits, d.previous?.visits), footer: "People and tabs, bots left out" },
              { label: "Visitors", value: count(d.visitors), ...change(d.visitors, d.previous?.visitors), footer: "Counted once a day" },
              { label: "Page views", value: count(d.views), ...change(d.views, d.previous?.views) },
              { label: "Net sales from visits", value: moneyList(d.money, "net"), footer: "Orders that began on a page" },
            ]}
          />
          <Since since={d.since} />
          <ChartCard title="Visits over time" description={`By channel, ${STEP_WORD[time.step]}.`} option={timeOption} replayKey={replayKey} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Channels" description="Share of all visits." option={channelOption} replayKey={replayKey} />
            <ChartCard title="Top sources" description="The site, link or campaign that sent people." option={sourceOption} replayKey={replayKey} />
            <ChartCard title="Devices" option={deviceOption} replayKey={replayKey} />
            <ChartCard title="Countries" description="From the visitor's connection, not their address." option={countryOption} replayKey={replayKey} />
          </div>
          <SectionCard title="Every source" description="Booked counts orders and registrations made during the visit.">
            <DataTable columns={columns} data={(d.sources || []).slice(0, 100)} getRowKey={(r) => `${r.channel}:${r.source}`} />
          </SectionCard>
          {d.campaigns?.length ? (
            <SectionCard title="Campaign tags" description="From utm_campaign in the link people followed.">
              <DataTable columns={[nameCell("Campaign"), { key: "source", header: "Source", render: (r) => <span className="text-muted-foreground">{r.source || "–"}</span> }, numberCell("visits", "Visits"), numberCell("done", "Booked")]} data={d.campaigns.slice(0, 50)} getRowKey={(r) => `${r.name}:${r.source}`} />
            </SectionCard>
          ) : null}
        </>
      ) : null}
    </ReportScreen>
  );
}

// ---------- Conversion Funnels ----------
export function FunnelScreen() {
  const filters = useReportFilters({ range: "30" });
  const { projectId, event, days, replayKey } = filters;
  const report = useReport(() => loadReport("visits", { projectId, eventId: event, days }), [projectId, event, days]);
  const d = report.data;
  const rows = useMemo(
    () => [
      { name: "Visited the page", value: d?.steps.visit || 0 },
      { name: "Opened checkout", value: d?.steps.checkout || 0 },
      { name: "Sent their details", value: d?.steps.payment || 0 },
      { name: "Booked", value: d?.steps.done || 0 },
    ],
    [d],
  );
  const funnelOption = useMemo(() => steps(rows), [rows]);
  const sources = useMemo(() => (d?.sources || []).filter((s) => s.visits >= 10).map((s) => ({ name: s.source, value: Math.round(share(s.done, s.visits) * 10) / 10 })).sort((a, b) => b.value - a.value).slice(0, 10), [d]);
  const sourceOption = useMemo(() => bars({ rows: sources, unit: "%", name: "booked" }), [sources]);
  const deviceOption = useMemo(() => bars({ rows: (d?.devices || []).map((x) => ({ name: deviceName(x), value: Math.round((share(x.done, x.visits) || 0) * 10) / 10 })), unit: "%", name: "booked" }), [d]);
  const columns = [
    nameCell("Event"),
    numberCell("visits", "Visits"),
    numberCell("checkout", "Opened checkout"),
    numberCell("payment", "Sent details"),
    numberCell("done", "Booked"),
    { key: "rate", header: "Share that booked", render: (r) => <ShareBar value={share(r.done, r.visits)} /> },
  ];
  return (
    <ReportScreen
      report={report}
      what="your funnel"
      icon={Filter}
      empty={!d?.visits}
      emptyTitle="No visits yet"
      emptyText={d?.since && (days || event !== "all") ? "Nobody visited in this choice. Try all events or a longer period." : NO_VISITS}
      header={
        <ReportHeader
          title="Conversion Funnels"
          description="How far visitors get, from opening the page to booking."
          filters={filters}
          exportName="funnel.csv"
          exportRows={(d?.events || []).map((e) => ({ Event: e.name, Visits: e.visits, "Opened checkout": e.checkout, "Sent details": e.payment, Booked: e.done }))}
        />
      }
    >
      {d ? (
        <>
          <StatsBar
            stats={[
              { label: "Visits", value: count(d.visits), ...change(d.visits, d.previous?.visits) },
              { label: "Booked", value: count(d.steps.done), ...change(d.steps.done, d.previous?.done), footer: "Orders and registrations" },
              { label: "Share that booked", value: percent(d.steps.done, d.steps.visit, 1) || "0%", footer: "Of all visits" },
              { label: "Left at checkout", value: percent(d.steps.checkout - d.steps.done, d.steps.checkout) || "0%", footer: "Opened it, didn't book" },
            ]}
          />
          <Since since={d.since} />
          <ChartCard title="Step by step" description="Each step as a share of all visits." option={funnelOption} height={260} replayKey={replayKey} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Booked, by source" description="Sources with at least 10 visits." option={sourceOption} replayKey={replayKey} empty={sources.length ? "" : "No source has 10 visits yet."} />
            <ChartCard title="Booked, by device" option={deviceOption} replayKey={replayKey} />
          </div>
          <SectionCard title="Every event">
            <DataTable columns={columns} data={d.events || []} getRowKey={(r) => r.id} />
          </SectionCard>
        </>
      ) : null}
    </ReportScreen>
  );
}

const EMAIL_RANGES = RANGE_OPTIONS.filter((r) => r.value !== "all");

// ---------- Email Performance ----------
export function EmailScreen() {
  const filters = useReportFilters({ range: "30" });
  const { projectId, days, replayKey } = filters;
  const report = useReport(() => loadEmailReport({ projectId, days }), [projectId, days]);
  const d = report.data;
  const sum = (key) => (d?.days || []).reduce((n, r) => n + (r[key] || 0), 0);
  const time = useMemo(() => timeline(d?.days, ["sent", "opened", "clicked"]), [d]);
  const timeOption = useMemo(() => trend({ labels: time.labels, lines: [{ name: "Sent", data: time.values.sent, bar: true, color: "#525252" }, { name: "Opened", data: time.values.opened }, { name: "Clicked", data: time.values.clicked }] }), [time]);
  const sent = sum("sent");
  const measured = sum("delivered") + sum("opened") + sum("bounced") > 0;
  const stepOption = useMemo(() => {
    const total = (key) => (d?.days || []).reduce((n, r) => n + (r[key] || 0), 0);
    return steps(["sent", "delivered", "opened", "clicked"].map((key) => ({ name: key[0].toUpperCase() + key.slice(1), value: total(key) })));
  }, [d]);
  const columns = [
    nameCell("Message"),
    { key: "kind", header: "Type", render: (r) => <span className="text-muted-foreground">{r.kind}</span> },
    numberCell("sent", "Sent"),
    { key: "opened", header: "Opened", render: (r) => <ShareBar value={measured ? share(r.opened, r.sent) : null} /> },
    { key: "clicked", header: "Clicked", render: (r) => <ShareBar value={share(r.clicked, r.sent)} /> },
    numberCell("bounced", "Bounced", (r) => (measured ? count(r.bounced) : "–")),
    numberCell("unsubscribed", "Unsubscribed"),
  ];
  const rate = (key) => (measured ? percent(sum(key), sent, 1) || "0%" : "–");
  return (
    <ReportScreen
      report={report}
      what="your email figures"
      icon={Mail}
      empty={!sent && !d?.messages.length}
      emptyTitle="No email sent yet"
      emptyText="Campaigns, sequences, workflows and announcements show here once they go out. Tickets and receipts aren't counted."
      header={
        <ReportHeader
          title="Email Performance"
          description="Campaigns, sequences, workflows and announcements. Tickets and receipts aren't counted."
          filters={filters}
          withEvent={false}
          ranges={EMAIL_RANGES}
          exportName="email-performance.csv"
          exportRows={(d?.messages || []).map((m) => ({ Message: m.name, Type: m.kind, Sent: m.sent, Delivered: m.delivered, Opened: m.opened, Clicked: m.clicked, Bounced: m.bounced, "Spam reports": m.complained, Unsubscribed: m.unsubscribed, Failed: m.failed }))}
        />
      }
    >
      {d ? (
        <>
          <StatsBar
            stats={[
              { label: "Sent", value: count(sent), footer: sum("failed") ? `${count(sum("failed"))} failed` : "None failed" },
              { label: "Opened", value: rate("opened"), footer: "An estimate, some apps hide it" },
              { label: "Clicked", value: percent(sum("clicked"), sent, 1) || "–", footer: `${count(sum("clicked"))} people` },
              { label: "Unsubscribed", value: count(sum("unsubscribed")), footer: percent(sum("unsubscribed"), sent, 1) || "None" },
            ]}
          />
          {sent && !measured ? <Note>No delivery or open reports have come in from the mail service for this period, so those figures stay empty. Clicks are counted by Geiger Events itself.</Note> : null}
          <ChartCard title="Over time" description={`Emails ${STEP_WORD[time.step]}, by the day they were sent (UTC).`} option={timeOption} replayKey={replayKey} empty={time.labels.length ? "" : "Nothing was sent in this period."} />
          {sent && measured ? <ChartCard title="From sent to clicked" description="Each step as a share of emails sent." option={stepOption} height={260} replayKey={replayKey} /> : null}
          <SectionCard title="Every message" description="Since each one began, latest first.">
            <DataTable columns={columns} data={d.messages} getRowKey={(r) => r.id} />
          </SectionCard>
        </>
      ) : null}
    </ReportScreen>
  );
}

const KINDS = { chat: "Chat messages", board: "Board posts", poll: "Poll votes", survey: "Survey answers", session: "Session check-ins" };

// ---------- Engagement ----------
export function EngagementScreen() {
  const filters = useReportFilters();
  const { projectId, event, days, replayKey } = filters;
  const report = useReport(() => loadReport("engagement", { projectId, eventId: event, days }), [projectId, event, days]);
  const d = report.data;
  const total = Object.values(d?.totals || {}).reduce((n, v) => n + v, 0);
  const time = useMemo(() => timelineBy((d?.series || []).map((s) => ({ ...s, name: KINDS[s.kind] || s.kind })), "name", "count", { from: days ? d?.range.from : null, to: null }), [d, days]);
  const timeOption = useMemo(() => trend({ labels: time.labels, lines: time.names.map((name) => ({ name, data: time.values[name], bar: true, stack: "all" })) }), [time]);
  const heatOption = useMemo(() => heat(d?.hours || []), [d]);
  const pollOption = useMemo(() => bars({ rows: (d?.polls || []).slice(0, 10).map((p) => ({ name: p.name, value: p.people })), name: "people" }), [d]);
  const sessionOption = useMemo(() => bars({ rows: (d?.sessions || []).slice(0, 10).map((s) => ({ name: s.name, value: s.people })), name: "people" }), [d]);
  const minutes = (d?.rooms || []).reduce((n, r) => n + Number(r.minutes || 0), 0);
  return (
    <ReportScreen
      report={report}
      what="engagement"
      icon={MessagesSquare}
      empty={!total && !d?.rooms.length}
      emptyTitle="No activity yet"
      emptyText={days || event !== "all" ? "Nothing in this choice. Try all events or all time." : "Chat messages, board posts, poll votes, survey answers and session check-ins from guests show here."}
      header={
        <ReportHeader
          title="Engagement"
          description="What guests did. Messages from your own team aren't counted."
          filters={filters}
          exportName="engagement.csv"
          exportRows={(d?.series || []).map((s) => ({ Day: s.day, Activity: KINDS[s.kind] || s.kind, Count: s.count }))}
        />
      }
    >
      {d ? (
        <>
          <StatsBar
            columns={3}
            stats={[
              ...Object.entries(KINDS).map(([key, label]) => ({ label, value: count(d.totals[key]), ...change(d.totals[key] || 0, d.previous?.[key]) })),
              { label: "Time in live rooms", value: minutes >= 120 ? `${count(minutes / 60)} h` : `${count(minutes)} min`, footer: `${count(d.rooms.reduce((n, r) => n + r.people, 0))} people` },
            ]}
          />
          <ChartCard title="Activity over time" description={`Everything together, ${STEP_WORD[time.step]}.`} option={timeOption} replayKey={replayKey} empty={time.labels.length ? "" : "No activity in this period."} />
          <ChartCard title="When guests are active" description="By weekday and hour, in the event's time zone." option={heatOption} replayKey={replayKey} empty={d.hours.length ? "" : "No activity in this period."} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Polls and surveys" description="People who answered, most first." option={pollOption} replayKey={replayKey} empty={d.polls.length ? "" : "No answers yet."} />
            <ChartCard title="Sessions" description="People checked in to each session." option={sessionOption} replayKey={replayKey} empty={d.sessions.length ? "" : "No session check-ins yet."} />
          </div>
          {d.channels.length ? (
            <SectionCard title="Chat rooms">
              <DataTable columns={[nameCell("Room"), { key: "event", header: "Event", render: (r) => <span className="text-muted-foreground">{r.event || "All events"}</span> }, numberCell("messages", "Messages")]} data={d.channels.slice(0, 50)} getRowKey={(r) => `${r.event}:${r.name}`} />
            </SectionCard>
          ) : null}
        </>
      ) : null}
    </ReportScreen>
  );
}
