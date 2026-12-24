"use client";

import React, { useMemo, useState } from "react";
import { ClipboardList, Handshake, TrendingUp, Users } from "lucide-react";

import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { DataTable, SectionCard, StatsBar } from "@/components/internal/shared/screen_kit";
import { STEP_WORD, count, moneyList, percent, timeline } from "@/lib/analytics/figures";
import { METHOD, forecastEvent, forecastLine } from "@/lib/analytics/forecast";
import { npsOf } from "@/lib/analytics/scores";
import { moneyText } from "@/lib/orders/money";
import { loadReport, loadSurveyReport } from "@/lib/supabase/analytics";

import { bars, donut, trend } from "./charts";
import { ChartCard, Note, ReportHeader, ReportScreen, nameCell, numberCell, strongCell, useCurrency, useReport, useReportFilters } from "./report_frame";

const day = (value) => (value ? new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) : "–");
const one = (n) => (n === null || n === undefined ? "–" : (Math.round(n * 10) / 10).toLocaleString("en-US"));

// ---------- Sponsor ROI ----------
export function SponsorScreen() {
  const filters = useReportFilters();
  const { projectId, event, replayKey } = filters;
  const report = useReport(() => loadReport("sponsors", { projectId, eventId: event }), [projectId, event]);
  const d = report.data;
  const { currency, picker } = useCurrency(d?.money);
  const sponsors = useMemo(() => (d?.sponsors || []).map((s) => ({ ...s, spend: s.sponsorship + s.booth, perLead: s.leads ? (s.sponsorship + s.booth) / s.leads : null })), [d]);
  const leadOption = useMemo(() => bars({ rows: [...sponsors].filter((s) => s.leads).sort((a, b) => b.leads - a.leads).slice(0, 10).map((s) => ({ name: s.name, value: s.leads })), name: "leads" }), [sponsors]);
  const costs = sponsors.filter((s) => s.currency === currency && s.perLead > 0).sort((a, b) => a.perLead - b.perLead);
  const costOption = useMemo(() => bars({ rows: costs.slice(0, 10).map((s) => ({ name: s.name, value: Math.round(s.perLead * 100) / 100 })), money: currency, name: "per lead" }), [costs, currency]);
  const time = useMemo(() => timeline(d?.series, ["leads"]), [d]);
  const timeOption = useMemo(() => trend({ labels: time.labels, lines: [{ name: "Leads", data: time.values.leads, bar: true, color: "#e7e7e7" }] }), [time]);
  const columns = [
    nameCell("Sponsor or exhibitor"),
    { key: "event", header: "Event", render: (r) => <span className="text-muted-foreground">{r.event}</span> },
    numberCell("sponsorship", "Sponsorship", (r) => (r.sponsorship || !r.pending ? moneyText(r.sponsorship, r.currency) : `${moneyText(r.pending, r.currency)} pending`)),
    numberCell("booth", "Booth", (r) => moneyText(r.booth, r.currency)),
    numberCell("leads", "Leads"),
    strongCell("perLead", "Cost per lead", (r) => (r.perLead ? moneyText(Math.round(r.perLead * 100) / 100, r.currency) : "–")),
  ];
  return (
    <ReportScreen
      report={report}
      what="sponsor figures"
      icon={Handshake}
      empty={!sponsors.length && !d?.enquiries.total}
      emptyTitle="No sponsors yet"
      emptyText="Sponsors, sold booths and the leads they capture at your event show here."
      header={
        <ReportHeader
          title="Sponsor ROI"
          description="What each sponsor paid and the leads they captured."
          filters={filters}
          withRange={false}
          exportName="sponsor-roi.csv"
          exportRows={sponsors.map((s) => ({ Name: s.name, Event: s.event, Currency: s.currency.toUpperCase(), Sponsorship: s.sponsorship, Pending: s.pending, Booth: s.booth, Leads: s.leads, "Cost per lead": s.perLead ? Math.round(s.perLead * 100) / 100 : "" }))}
        />
      }
    >
      {d ? (
        <>
          <StatsBar
            stats={[
              { label: "Sponsorship", value: moneyList(d.money, "confirmed"), footer: d.money.some((m) => m.pending) ? `${moneyList(d.money, "pending")} not confirmed yet` : "Confirmed amounts" },
              { label: "Booths sold", value: moneyList(d.money, "booths") },
              { label: "Leads captured", value: count(d.leads), footer: "Scanned or added at the event" },
              { label: "Spots filled", value: d.spots.total ? `${count(d.spots.filled)} of ${count(d.spots.total)}` : "–", footer: d.enquiries.total ? `${count(d.enquiries.won)} of ${count(d.enquiries.total)} enquiries won` : "No enquiries yet" },
            ]}
          />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Leads per sponsor" description="Most first." option={leadOption} height={340} replayKey={replayKey} empty={d.leads ? "" : "No leads captured yet. Turn on Lead Retrieval for the day of the event."} />
            <ChartCard title="Cost per lead" description="What they paid, divided by their leads. Lowest first." action={picker} option={costOption} height={340} replayKey={`${replayKey}|${currency}`} empty={costs.length ? "" : "Needs a sponsor with both a payment and a lead."} />
          </div>
          {time.labels.length ? <ChartCard title="Leads over time" description={`Leads ${STEP_WORD[time.step]}.`} option={timeOption} height={260} replayKey={replayKey} /> : null}
          <SectionCard title="Every sponsor" description="Impressions and sales made by sponsors aren't measured, so they aren't shown.">
            <DataTable columns={columns} data={sponsors} getRowKey={(r) => `${r.event_id}:${r.name}:${r.currency}`} />
          </SectionCard>
        </>
      ) : null}
    </ReportScreen>
  );
}

// ---------- Revenue Forecasting ----------
export function ForecastScreen() {
  const filters = useReportFilters();
  const { projectId } = filters;
  const report = useReport(() => loadReport("pace", { projectId }), [projectId]);
  const rows = useMemo(() => (report.data?.events || []).map((e) => ({ event: e, ...forecastEvent(e) })), [report.data]);
  const ready = useMemo(() => rows.filter((r) => r.ready), [rows]);
  const [picked, setPicked] = useState("");
  const shown = ready.find((r) => r.id === picked) || ready[0];
  const lineOption = useMemo(() => {
    if (!shown) return null;
    const line = forecastLine(shown.event, shown);
    return trend({
      labels: line.days.map((d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" })),
      lines: [
        { name: "Sold", data: line.sold, area: true, color: "#ffffff" },
        { name: "Expected", data: line.expected, dashed: true, color: "#a3a3a3" },
        { name: "Low", data: line.low, dashed: true, faint: true, color: "#737373" },
        { name: "High", data: line.high, dashed: true, faint: true, color: "#737373" },
      ],
    });
  }, [shown]);
  const totals = (field) => ready.flatMap((r) => r.money.map((m) => ({ currency: m.currency, value: m[field] })));
  const columns = [
    nameCell("Event"),
    { key: "date", header: "Date", render: (r) => <span className="text-muted-foreground">{day(r.date)}</span> },
    numberCell("sold", "Sold so far"),
    numberCell("pace", "Per day", (r) => (r.ready ? one(r.pace) : "–")),
    strongCell("expected", "Expected", (r) => (r.ready ? `${count(r.expected)} (${count(r.low)}–${count(r.high)})` : "–")),
    strongCell("money", "Expected net sales", (r) => (r.ready ? moneyList(r.money, "expected") : "–")),
    { key: "why", header: "", render: (r) => <span className="text-xs text-text-secondary">{r.ready ? (r.fullOn ? `Full around ${day(r.fullOn)}` : "") : r.why}</span> },
  ];
  return (
    <ReportScreen
      report={report}
      what="the forecast"
      icon={TrendingUp}
      empty={!rows.length}
      emptyTitle="Nothing to forecast"
      emptyText="Publish an event with a date ahead. A forecast appears after 14 days of sales and 10 orders."
      header={
        <ReportHeader
          title="Revenue Forecasting"
          description="Where your upcoming events are heading."
          exportName="forecast.csv"
          exportRows={rows.map((r) => ({ Event: r.name, Date: r.date, Sold: r.sold, "Per day": r.ready ? Math.round(r.pace * 100) / 100 : "", Expected: r.ready ? r.expected : "", Low: r.ready ? r.low : "", High: r.ready ? r.high : "", "Net sales so far": moneyList(r.money, r.ready ? "now" : "net"), "Expected net sales": r.ready ? moneyList(r.money, "expected") : "", Note: r.ready ? "" : r.why }))}
        />
      }
    >
      <Note>{METHOD} Real sales often speed up near the date, so read it as a careful guess.</Note>
      {ready.length ? (
        <>
          <StatsBar
            stats={[
              { label: "Expected net sales", value: moneyList(totals("expected"), "value"), footer: `${moneyList(totals("now"), "value")} so far` },
              { label: "Expected tickets", value: count(ready.reduce((n, r) => n + r.expected, 0)), footer: `${count(ready.reduce((n, r) => n + r.sold, 0))} so far` },
              { label: "Selling per day", value: one(ready.reduce((n, r) => n + r.pace, 0)), footer: "Tickets, last 14 days" },
              { label: "Heading for full", value: count(ready.filter((r) => r.fullOn).length), footer: `Of ${count(ready.length)} with a forecast` },
            ]}
          />
          <ChartCard
            title={shown.name}
            description="Tickets sold, then the forecast to the day of the event."
            action={ready.length > 1 ? <FilterDropdown value={shown.id} onValueChange={setPicked} options={ready.map((r) => ({ value: r.id, label: r.name }))} /> : null}
            option={lineOption}
            height={340}
            replayKey={shown.id}
          />
        </>
      ) : null}
      <SectionCard title="Upcoming events" description={ready.length ? "Expected tickets, with the low and high in brackets." : "None has enough sales for a forecast yet."}>
        <DataTable columns={columns} data={rows} getRowKey={(r) => r.id} />
      </SectionCard>
    </ReportScreen>
  );
}

const npsWord = (score) => (score === null ? "Needs a 0 to 10 question" : score >= 50 ? "Excellent" : score >= 0 ? "More fans than critics" : "More critics than fans");

// ---------- Surveys & NPS ----------
export function SurveysScreen() {
  const filters = useReportFilters();
  const { projectId, event, replayKey } = filters;
  const report = useReport(() => loadSurveyReport({ projectId, eventId: event }), [projectId, event]);
  const d = report.data;
  const total = d?.total;
  const nps = total ? npsOf(total.nps) : null;
  const spreadOption = useMemo(() => trend({ labels: Array.from({ length: 11 }, (_, i) => `${i}`), zoom: false, lines: [{ name: "People", data: total?.spread || [], bar: true, color: "#e7e7e7" }] }), [total]);
  const starOption = useMemo(() => bars({ rows: [5, 4, 3, 2, 1].map((n) => ({ name: `${n} of 5`, value: total?.stars[n - 1] || 0 })), name: "ratings" }), [total]);
  const columns = [
    nameCell("Survey", (r) => r.record.name || "Untitled survey"),
    numberCell("responses", "Responses"),
    strongCell("nps", "NPS", (r) => npsOf(r.nps) ?? "–"),
    numberCell("average", "Average rating", (r) => (r.average === null ? "–" : `${one(r.average)} of 5`)),
  ];
  return (
    <ReportScreen
      report={report}
      what="survey results"
      icon={ClipboardList}
      empty={!d?.surveys.length}
      emptyTitle={d?.count ? "No answers yet" : "No surveys yet"}
      emptyText={d?.count ? "Results show here as soon as someone answers." : "Create one under Community, Surveys. Ask a 0 to 10 question to get an NPS score."}
      header={
        <ReportHeader
          title="Surveys & NPS"
          description="What guests said, over all your surveys."
          filters={filters}
          withRange={false}
          exportName="surveys.csv"
          exportRows={(d?.surveys || []).flatMap((s) => s.questions.flatMap((q) => (q.bars || []).map((b) => ({ Survey: s.record.name, Question: q.text, Answer: b.answer, People: b.people, "Share %": b.share }))))}
        />
      }
    >
      {d?.surveys.length ? (
        <>
          <StatsBar
            stats={[
              { label: "NPS", value: nps === null ? "–" : `${nps}`, footer: npsWord(nps) },
              { label: "Average rating", value: total.average === null ? "–" : `${one(total.average)} of 5`, footer: total.ratings ? `${count(total.ratings)} ratings` : "Needs a rating question" },
              { label: "Responses", value: count(total.responses), footer: `${count(d.surveys.length)} survey${d.surveys.length === 1 ? "" : "s"}` },
              { label: "Fans", value: percent(total.nps.promoters, total.nps.answers) || "–", footer: total.nps.answers ? `${percent(total.nps.detractors, total.nps.answers)} are critics` : "Scored 9 or 10" },
            ]}
          />
          {d.left > 0 ? <Note>These figures cover your 40 latest answered surveys. {count(d.left)} older ones are left out.</Note> : null}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Would they recommend you?" description="0 to 10. NPS is the share scoring 9 or 10, less the share scoring 0 to 6." option={spreadOption} replayKey={replayKey} empty={total.nps.answers ? "" : "No survey has a 0 to 10 question."} />
            <ChartCard title="Ratings" description="All 1 to 5 questions together." option={starOption} replayKey={replayKey} empty={total.ratings ? "" : "No survey has a rating question."} />
          </div>
          <SectionCard title="Every survey" description="Open a survey under Community to see each question.">
            <DataTable columns={columns} data={d.surveys} getRowKey={(r) => r.record.id} />
          </SectionCard>
          {d.comments.length ? (
            <SectionCard title="Latest comments" description="Written answers from the surveys answered last.">
              <ul className="divide-y divide-border">
                {d.comments.map((c) => (
                  <li key={c.id} className="py-3 first:pt-0 last:pb-0">
                    <p className="whitespace-pre-wrap break-words text-sm text-foreground">{c.answer}</p>
                    <p className="mt-1 text-xs text-text-secondary">
                      {c.question} · {c.survey}
                    </p>
                  </li>
                ))}
              </ul>
            </SectionCard>
          ) : null}
        </>
      ) : null}
    </ReportScreen>
  );
}

const LEAD_TIMES = ["On the day", "1–2 days before", "3–7 days before", "1–2 weeks before", "2–4 weeks before", "1–2 months before", "Earlier"];

// ---------- Demographics ----------
export function DemographicsScreen() {
  const filters = useReportFilters();
  const { projectId, event, replayKey } = filters;
  const report = useReport(() => loadReport("audience", { projectId, eventId: event }), [projectId, event]);
  const d = report.data;
  const partyOption = useMemo(() => bars({ rows: (d?.parties || []).map((p) => ({ name: p.size >= 6 ? "6 or more" : p.size === 1 ? "Alone" : `${p.size} people`, value: p.bookings })), name: "bookings" }), [d]);
  const leadOption = useMemo(() => bars({ rows: (d?.lead || []).map((l) => ({ name: LEAD_TIMES[l.bucket], value: l.tickets })), name: "tickets" }), [d]);
  const placeOption = useMemo(() => bars({ rows: (d?.locations || []).slice(0, 10).map((l) => ({ name: l.name, value: l.people })), name: "people" }), [d]);
  const companyOption = useMemo(() => bars({ rows: (d?.companies || []).slice(0, 10).map((l) => ({ name: l.name, value: l.people })), name: "people" }), [d]);
  return (
    <ReportScreen
      report={report}
      what="your audience"
      icon={Users}
      empty={!d?.people}
      emptyTitle="No guests yet"
      emptyText={event !== "all" ? "This event has no guests yet." : "Who your guests are shows here once people book or register."}
      header={
        <ReportHeader
          title="Demographics"
          description="Who your guests are, from what they told you. Nothing is guessed."
          filters={filters}
          withRange={false}
          exportName="audience.csv"
          exportRows={(d?.questions || []).flatMap((q) => q.answers.map((a) => ({ Question: q.label, Answer: a.answer, People: a.people })))}
        />
      }
    >
      {d ? (
        <>
          <StatsBar
            stats={[
              { label: "Expected people", value: count(d.people), footer: "Tickets and RSVPs" },
              { label: "Guests we know", value: count(d.guests), footer: "Different email addresses" },
              { label: "Came back", value: percent(d.returning, d.guests) || "0%", footer: `${count(d.returning)} booked more than one event` },
              { label: "Questions asked", value: count(d.questions.length), footer: "With answers to pick from" },
            ]}
          />
          {d.questions.length ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {d.questions.slice(0, 12).map((q) => (
                <Question key={q.label} question={q} replayKey={replayKey} />
              ))}
            </div>
          ) : (
            <Note>To see age groups, interests or anything else, add a question with answers to pick from to your event&apos;s registration form. Dietary and accessibility answers are never shown here.</Note>
          )}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Who they come with" description="People per booking." option={partyOption} replayKey={replayKey} empty={d.parties.length ? "" : "No bookings yet."} />
            <ChartCard title="When they book" description="How long before the event." option={leadOption} replayKey={replayKey} empty={d.lead.length ? "" : "No tickets sold for a dated event yet."} />
            {d.locations.length ? <ChartCard title="Where they live" description="From your contact book." option={placeOption} replayKey={replayKey} /> : null}
            {d.companies.length ? <ChartCard title="Companies" description="From your contact book." option={companyOption} replayKey={replayKey} /> : null}
          </div>
        </>
      ) : null}
    </ReportScreen>
  );
}

function Question({ question, replayKey }) {
  const option = useMemo(() => {
    const rows = question.answers.map((a) => ({ name: a.answer, value: a.people }));
    return rows.length > 5 ? bars({ rows: rows.slice(0, 10), name: "people" }) : donut({ rows, unit: "people" });
  }, [question]);
  return <ChartCard title={question.label} description={`${count(question.answered)} answered.`} option={option} replayKey={replayKey} />;
}
