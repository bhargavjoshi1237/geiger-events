"use client";

import React, { useMemo } from "react";
import { Radio, ScanLine, Ticket, TrendingUp } from "lucide-react";

import { DataTable, SectionCard, StatsBar, StatusPill } from "@/components/internal/shared/screen_kit";
import { STEP_WORD, arrivalCurve, change, count, moneyChange, moneyList, percent, timeline } from "@/lib/analytics/figures";
import { moneyText } from "@/lib/orders/money";
import { loadReport } from "@/lib/supabase/analytics";

import { bars, donut, trend } from "./charts";
import { ChartCard, Note, ReportHeader, ReportScreen, ShareBar, TestNote, nameCell, numberCell, strongCell, useCurrency, useReport, useReportFilters } from "./report_frame";

const day = (value) => (value ? new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) : "No date");
const eventName = (r) => `${r.name || "Untitled event"}${r.deleted ? " (deleted)" : ""}`;
const share = (part, of) => (Number(of) > 0 ? (100 * part) / of : null);
const average = (money) => moneyList((money || []).map((m) => ({ currency: m.currency, value: m.paid ? m.gross / m.paid : 0 })), "value");

// ---------- Sales ----------
export function SalesScreen() {
  const filters = useReportFilters();
  const { projectId, event, days, replayKey } = filters;
  const report = useReport(() => loadReport("sales", { projectId, eventId: event, days }), [projectId, event, days]);
  const d = report.data;
  const { currency, picker } = useCurrency(d?.money);

  const sales = useMemo(() => {
    const rows = (d?.series || []).filter((r) => r.currency === currency);
    return timeline(rows, ["net", "tickets"], { from: days ? d?.range.from : null, to: d?.range.to });
  }, [d, currency, days]);
  const types = useMemo(() => (d?.ticketTypes || []).filter((t) => t.tickets > 0).map((t) => ({ name: t.name, value: t.tickets })), [d]);
  const events = useMemo(() => (d?.events || []).filter((e) => e.currency === currency && e.net > 0).slice(0, 10).map((e) => ({ name: eventName(e), value: e.net })), [d, currency]);
  const trendOption = useMemo(
    () => trend({ labels: sales.labels, lines: [{ name: "Net sales", data: sales.values.net, money: currency, area: true }, { name: "Tickets", data: sales.values.tickets, bar: true, right: true, color: "#525252" }] }),
    [sales, currency],
  );
  const typeOption = useMemo(() => donut({ rows: types, unit: "tickets" }), [types]);
  const eventOption = useMemo(() => bars({ rows: events, money: currency }), [events, currency]);

  const before = d?.previous;
  const stats = d && [
    { label: "Net sales", value: moneyList(d.money, "net"), ...moneyChange(d.money, before?.money, "net"), footer: `${moneyList(d.money, "gross")} before refunds` },
    { label: "Orders", value: count(d.orders), ...change(d.orders, before?.orders), footer: d.cancelled ? `${count(d.cancelled)} cancelled, not counted` : "None cancelled" },
    { label: "Tickets sold", value: count(d.tickets), ...change(d.tickets, before?.tickets), footer: "Without cancelled and refunded orders" },
    { label: "Refunded", value: moneyList(d.money, "refunded"), footer: d.refundedOrders ? `${count(d.refundedOrders)} order${d.refundedOrders === 1 ? "" : "s"}` : "No refunds" },
    { label: "Average order", value: average(d.money), footer: "Paid orders, before refunds" },
    { label: "Tax collected", value: moneyList(d.money, "tax_kept"), footer: "Inside net sales, after refunds" },
  ];
  const columns = [
    nameCell("Event", eventName),
    numberCell("orders", "Orders"),
    numberCell("tickets", "Tickets"),
    numberCell("refunded", "Refunded", (r) => moneyText(r.refunded, r.currency)),
    strongCell("net", "Net sales", (r) => moneyText(r.net, r.currency)),
    { key: "held", header: "Seats sold", render: (r) => <ShareBar value={share(r.held, r.capacity)} /> },
  ];

  return (
    <ReportScreen
      report={report}
      what="your sales"
      icon={Ticket}
      empty={!d?.allOrders}
      emptyTitle="No orders yet"
      emptyText={days || event !== "all" ? "Nothing was sold for this choice. Try all events or all time." : "Sales appear here with your first order."}
      header={
        <ReportHeader
          title="Sales"
          description="What you sold, the same figures as the Orders screen."
          filters={filters}
          exportName="sales-by-event.csv"
          exportRows={(d?.events || []).map((e) => ({ Event: eventName(e), Date: e.date || "", Currency: e.currency.toUpperCase(), Orders: e.orders, Tickets: e.tickets, "Before refunds": e.gross, Refunded: e.refunded, "Net sales": e.net }))}
        />
      }
    >
      {d ? (
        <>
          <StatsBar stats={stats} columns={3} />
          <TestNote test={d.test} />
          {d.instalments?.length ? <Note>{d.instalments.map((i) => `${count(i.orders)} order${i.orders === 1 ? " is" : "s are"} paid in instalments (${i.currency.toUpperCase()})`).join(", ")}. The full order is counted here, even before the last payment.</Note> : null}
          <ChartCard title="Sales over time" description={`Net sales and tickets ${STEP_WORD[sales.step]}, by the day of the order.`} action={picker} option={trendOption} replayKey={`${replayKey}|${currency}`} empty={sales.labels.length ? "" : "No sales in this currency."} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Ticket types" description="Tickets sold per type." option={typeOption} height={340} replayKey={replayKey} empty={types.length ? "" : "No tickets sold."} />
            <ChartCard title="Sales per event" description="Net sales, highest first." option={eventOption} height={340} replayKey={`${replayKey}|${currency}`} empty={events.length ? "" : "No net sales in this currency."} />
          </div>
          <SectionCard title="Every event" description="An event sold in two currencies has a line for each.">
            <DataTable columns={columns} data={(d.events || []).map((e) => ({ ...e, key: `${e.id}:${e.currency}` }))} getRowKey={(r) => r.key} />
          </SectionCard>
        </>
      ) : null}
    </ReportScreen>
  );
}

const METHODS = { qr: "Ticket code", search: "Name search", manual: "By hand", kiosk: "Kiosk", nfc: "Wristband or badge", self: "Self check-in", door: "Door sale" };

// ---------- Attendance ----------
export function AttendanceScreen() {
  const filters = useReportFilters();
  const { projectId, event, days, replayKey } = filters;
  const report = useReport(() => loadReport("attendance", { projectId, eventId: event, days }), [projectId, event, days]);
  const d = report.data;
  const curve = useMemo(() => arrivalCurve(d?.curve), [d]);
  const curveOption = useMemo(() => trend({ labels: curve.labels, lines: [{ name: "Arrivals", data: curve.arrivals, bar: true, color: "#525252" }, { name: "Total arrived", data: curve.total, area: true }] }), [curve]);
  const gateOption = useMemo(() => bars({ rows: (d?.gates || []).slice(0, 10).map((g) => ({ name: g.name, value: g.people })) }), [d]);
  const methodOption = useMemo(() => donut({ rows: (d?.methods || []).map((m) => ({ name: METHODS[m.name] || m.name, value: m.people })), unit: "people" }), [d]);
  const columns = [
    nameCell("Event", eventName),
    { key: "date", header: "Date", render: (r) => <span className="text-muted-foreground">{day(r.date)}</span> },
    numberCell("expected", "Expected"),
    numberCell("came", "Came", (r) => (r.started ? count(r.came + r.extra) : "–")),
    { key: "rate", header: "Show rate", render: (r) => <ShareBar value={r.started && (r.came || r.extra) ? share(r.came, r.expected) : null} /> },
  ];
  const none = !d?.expected && !d?.arrived;
  return (
    <ReportScreen
      report={report}
      what="attendance"
      icon={ScanLine}
      empty={none}
      emptyTitle="Nobody expected yet"
      emptyText={days || event !== "all" ? "No event in this choice has guests. Try all events or all time." : "Guests who book or register appear here, and check-ins once doors open."}
      header={
        <ReportHeader
          title="Attendance"
          description="Who was expected and who came. The period looks at the event's date."
          filters={filters}
          exportName="attendance.csv"
          exportRows={(d?.events || []).map((e) => ({ Event: eventName(e), Date: e.date || "", Expected: e.expected, Came: e.came, "Came without booking": e.extra }))}
        />
      }
    >
      {d ? (
        <>
          <StatsBar
            stats={[
              { label: "Expected", value: count(d.expected), footer: "Tickets and RSVPs" },
              { label: "Checked in", value: count(d.arrived), footer: d.extra ? `${count(d.extra)} without a booking` : "Counted once each" },
              { label: "Show rate", value: percent(d.measured.came, d.measured.expected) || "–", footer: d.measured.events ? `Over ${count(d.measured.events)} event${d.measured.events === 1 ? "" : "s"} with check-ins` : "Needs an event with check-ins" },
              { label: "No-shows", value: count(d.noShows.people), footer: d.noShows.events ? `At ${count(d.noShows.events)} finished event${d.noShows.events === 1 ? "" : "s"}` : "After an event ends" },
            ]}
          />
          <ChartCard title="Arrivals" description={`First check-ins per quarter hour, in local time${event === "all" ? ", all events together" : ""}.`} option={curveOption} replayKey={replayKey} empty={curve.labels.length ? "" : "No check-ins yet."} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Entrances" description="Where people came in." option={gateOption} replayKey={replayKey} empty={d.gates.length ? "" : "No check-ins yet."} />
            <ChartCard title="How they checked in" description="By the way each person was let in." option={methodOption} replayKey={replayKey} empty={d.methods.length ? "" : "No check-ins yet."} />
          </div>
          <SectionCard title="Every event" description="Events without a single check-in have no show rate.">
            <DataTable columns={columns} data={d.events || []} getRowKey={(r) => r.id} />
          </SectionCard>
        </>
      ) : null}
    </ReportScreen>
  );
}

// ---------- Cross-event Reporting ----------
export function CrossEventScreen() {
  const filters = useReportFilters();
  const { projectId, days, replayKey } = filters;
  const report = useReport(() => loadReport("portfolio", { projectId, days }), [projectId, days]);
  const d = report.data;
  const { currency, picker } = useCurrency(d?.money);
  const events = useMemo(
    () =>
      (d?.events || []).map((e) => {
        const gross = e.money.reduce((n, m) => (m.currency === currency ? n + m.gross : n), 0);
        const net = e.money.reduce((n, m) => (m.currency === currency ? n + m.net : n), 0);
        return { ...e, gross, net, sold: share(e.tickets, e.capacity), showed: e.started && (e.came || e.extra) ? share(e.came, e.expected) : null, kept: share(net, gross), back: share(e.returning, e.buyers) };
      }),
    [d, currency],
  );
  const moneyOption = useMemo(() => bars({ rows: [...events].filter((e) => e.net > 0).sort((a, b) => b.net - a.net).slice(0, 12).map((e) => ({ name: eventName(e), value: e.net })), money: currency }), [events, currency]);
  const compared = events.filter((e) => e.sold !== null || e.showed !== null).slice(0, 8);
  const compareOption = useMemo(
    () =>
      trend({
        labels: compared.map((e) => (e.name || "Untitled event").slice(0, 18)),
        zoom: false,
        unit: "%",
        lines: [
          { name: "Seats sold", data: compared.map((e) => (e.sold === null ? null : Math.round(e.sold))), bar: true, color: "#e7e7e7" },
          { name: "Show rate", data: compared.map((e) => (e.showed === null ? null : Math.round(e.showed))), bar: true, color: "#737373" },
        ],
      }),
    [compared],
  );
  const columns = [
    nameCell("Event", eventName),
    { key: "date", header: "Date", render: (r) => <span className="text-muted-foreground">{day(r.date)}</span> },
    numberCell("tickets", "Tickets"),
    strongCell("money", "Net sales", (r) => moneyList(r.money, "net")),
    { key: "sold", header: "Seats sold", render: (r) => <ShareBar value={r.sold} /> },
    { key: "showed", header: "Show rate", render: (r) => <ShareBar value={r.showed} /> },
    { key: "back", header: "Bought before", render: (r) => <ShareBar value={r.back} /> },
  ];
  const tickets = events.reduce((n, e) => n + e.tickets, 0);
  const [cameSum, expectedSum] = events.reduce(([a, b], e) => (e.showed === null ? [a, b] : [a + e.came, b + e.expected]), [0, 0]);
  return (
    <ReportScreen
      report={report}
      what="your events"
      icon={TrendingUp}
      empty={!d?.count}
      emptyTitle="No events to compare"
      emptyText={days ? "No event falls in this period. Try all time." : "Events appear here once you create them."}
      header={
        <ReportHeader
          title="Cross-event Reporting"
          description="Your events side by side. The period looks at the event's date."
          filters={filters}
          withEvent={false}
          exportName="events-compared.csv"
          exportRows={events.flatMap((e) =>
            (e.money.length ? e.money : [{ currency: "", gross: 0, refunded: 0, net: 0 }]).map((m) => ({ Event: eventName(e), Date: e.date || "", Orders: e.orders, Tickets: e.tickets, Capacity: e.capacity || "", Expected: e.expected, Came: e.came, Currency: m.currency.toUpperCase(), "Before refunds": m.gross, Refunded: m.refunded, "Net sales": m.net })),
          )}
        />
      }
    >
      {d ? (
        <>
          <StatsBar
            stats={[
              { label: "Events", value: count(d.count) },
              { label: "Net sales", value: moneyList(d.money, "net"), footer: `${moneyList(d.money, "gross")} before refunds` },
              { label: "Tickets sold", value: count(tickets) },
              { label: "Show rate", value: percent(cameSum, expectedSum) || "–", footer: "Events with check-ins" },
            ]}
          />
          <TestNote test={{ orders: d.test }} />
          <ChartCard title="Net sales per event" description="Highest first." action={picker} option={moneyOption} height={360} replayKey={`${replayKey}|${currency}`} empty={events.some((e) => e.net > 0) ? "" : "No net sales yet."} />
          <ChartCard title="Seats and attendance" description="Seats sold needs a capacity, and show rate needs check-ins. Latest eight events." option={compareOption} replayKey={replayKey} empty={compared.length ? "" : "Set a capacity or check guests in to compare events."} />
          <SectionCard title="Every event" description="Bought before means the buyer had an earlier order for another event.">
            <DataTable columns={columns} data={events} getRowKey={(r) => r.id} />
          </SectionCard>
        </>
      ) : null}
    </ReportScreen>
  );
}

const REFRESH = 20_000;

// ---------- Real-time ----------
export function RealtimeScreen() {
  const filters = useReportFilters();
  const { projectId, event } = filters;
  const report = useReport(() => loadReport("live", { projectId, eventId: event }), [projectId, event], { everyMs: REFRESH });
  const d = report.data;
  const minutes = useMemo(() => {
    const at = (m) => new Date(m.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    return { labels: (d?.minutes || []).map(at), arrivals: (d?.minutes || []).map((m) => m.arrivals), orders: (d?.minutes || []).map((m) => m.orders) };
  }, [d]);
  const minuteOption = useMemo(() => trend({ labels: minutes.labels, zoom: false, lines: [{ name: "Arrivals", data: minutes.arrivals, bar: true, color: "#e7e7e7" }, { name: "Orders", data: minutes.orders, bar: true, color: "#737373" }] }), [minutes]);
  const typeOption = useMemo(() => bars({ rows: (d?.ticketTypes || []).filter((t) => t.tickets > 0).slice(0, 10).map((t) => ({ name: t.name, value: t.tickets })) }), [d]);
  const inside = (d?.events || []).reduce((n, e) => n + e.inside, 0);
  const lately = minutes.arrivals.reduce((n, v) => n + v, 0);
  const columns = [
    nameCell("Event", eventName),
    numberCell("inside", "Inside now"),
    numberCell("capacity", "Capacity", (r) => (r.capacity ? count(r.capacity) : "No limit")),
    { key: "full", header: "How full", render: (r) => <ShareBar value={share(r.inside, r.capacity)} /> },
  ];
  return (
    <ReportScreen
      report={report}
      what="live figures"
      icon={Radio}
      empty={!d?.events.length && !d?.orders}
      emptyTitle="Nothing live right now"
      emptyText="On the day of an event, people inside, arrivals and new orders show here."
      header={<ReportHeader title="Real-time" description="Refreshes every 20 seconds while this page is open." filters={filters} withRange={false} />}
    >
      {d ? (
        <>
          <StatsBar
            stats={[
              { label: "Inside now", value: count(inside), footer: "Checked in, not checked out" },
              { label: "Arrivals", value: count(lately), footer: "Last 30 minutes" },
              { label: "Orders today", value: count(d.orders), footer: `${count(d.tickets)} ticket${d.tickets === 1 ? "" : "s"}` },
              { label: "Net sales today", value: moneyList(d.money, "net"), footer: d.test ? `${count(d.test)} paid with test cards` : "Today in the event's time zone" },
            ]}
          />
          <p className="flex items-center gap-2 text-xs text-text-secondary" role="status">
            <StatusPill status="live" map={{ live: { label: "Live", variant: "success" } }} />
            Updated {new Date(d.at).toLocaleTimeString("en-GB")}
          </p>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Last 30 minutes" description="Arrivals and orders per minute." option={minuteOption} />
            <ChartCard title="Tickets sold today" description="Per type." option={typeOption} empty={d.ticketTypes.some((t) => t.tickets > 0) ? "" : "No tickets sold today."} />
          </div>
          {d.events.length ? (
            <SectionCard title="Events today" description="How full each one is.">
              <DataTable columns={columns} data={d.events} getRowKey={(r) => r.id} />
            </SectionCard>
          ) : null}
        </>
      ) : null}
    </ReportScreen>
  );
}
