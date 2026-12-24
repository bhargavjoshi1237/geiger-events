"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Download, MessageSquareText, RefreshCw } from "lucide-react";
import { LoadingArea } from "@geiger/ui";
import { toast } from "sonner";

import { DataTable, EmptyState, LoadError, SectionCard } from "@/components/internal/shared/screen_kit";
import { formatDateTime } from "@/components/internal/screens/campaigns/constants";
import { Button } from "@geiger/ui/button";
import { questionsOf, summarise } from "@/lib/community/questions";
import { communityResults, listResponses, RESPONSES_PAGE } from "@/lib/supabase/community";

const cell = (value) => (Array.isArray(value) ? value.join(", ") : value || "");
// A leading = + - or @ would run as a formula in a spreadsheet.
const csv = (value) => `"${String(value ?? "").replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
const who = (r) => r.name || r.email || "Someone with the link";

async function downloadAll(record, questions) {
  const lines = [["Name", "Email", "Answered", ...questions.map((q) => q.text)].map(csv).join(",")];
  for (let page = 0; ; page += 1) {
    const res = await listResponses(record.id, { page });
    if (!res) return false;
    for (const r of res.rows) lines.push([r.name, r.email, r.updated_at, ...questions.map((q) => cell(r.answers[q.id]))].map(csv).join(","));
    if (res.rows.length < RESPONSES_PAGE) break;
  }
  const url = URL.createObjectURL(new Blob(["\ufeff", lines.join("\r\n")], { type: "text/csv" }));
  Object.assign(document.createElement("a"), { href: url, download: `${(record.name || "answers").replace(/[^\w -]+/g, "").trim() || "answers"}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

// What people answered: totals per question, then everyone's own answers.
export function AnswersPanel({ record }) {
  const [state, setState] = useState(null);
  const [page, setPage] = useState(0);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const questions = useMemo(() => questionsOf(record), [record]);

  useEffect(() => {
    let alive = true;
    Promise.all([communityResults(record.id), listResponses(record.id, { page })]).then(([tally, list]) => alive && setState(tally && list ? { tally, ...list } : { failed: true }));
    return () => {
      alive = false;
    };
  }, [record.id, page, tick]);

  if (!state) return <LoadingArea panel label="Loading answers" />;
  if (state.failed) return <LoadError what="the answers" onRetry={() => { setState(null); setTick((t) => t + 1); }} />;
  if (!state.total) return <div className="rounded-xl border border-border bg-surface-subtle"><EmptyState icon={MessageSquareText} title="No answers yet" description={record.status === "Draft" ? "Open it to start collecting them." : "They show up here as people answer."} /></div>;

  const summary = summarise(questions, state.tally, state.total).filter((q) => q.bars);
  const pages = Math.ceil(state.total / RESPONSES_PAGE);
  const download = async () => {
    setBusy(true);
    if (!(await downloadAll(record, questions))) toast.error("Couldn't download the answers. Try again.");
    setBusy(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-text-secondary"><span className="font-medium tabular-nums text-foreground">{state.total.toLocaleString("en-US")}</span> {state.total === 1 ? "person" : "people"} answered</p>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setTick((t) => t + 1)}><RefreshCw className="h-4 w-4" /> Refresh</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={download}><Download className="h-4 w-4" /> Download CSV</Button>
        </div>
      </div>
      {summary.map((q) => (
        <SectionCard key={q.id} title={q.text} description={[q.average != null && `Average ${q.average}`, q.nps != null && `Net Promoter Score ${q.nps}`].filter(Boolean).join(" · ") || undefined}>
          <div className="space-y-3">
            {q.bars.map((b) => (
              <div key={b.answer} className="space-y-1">
                <div className="flex justify-between gap-3 text-sm"><span className="text-foreground">{b.answer}{b.removed ? <span className="text-text-tertiary"> (removed option)</span> : null}</span><span className="tabular-nums text-text-secondary">{b.people.toLocaleString("en-US")} · {b.share}%</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-surface-strong"><div className="h-full rounded-full bg-foreground" style={{ width: `${b.share}%` }} /></div>
              </div>
            ))}
          </div>
        </SectionCard>
      ))}
      <DataTable
        data={state.rows}
        getRowKey={(r) => r.id}
        columns={[
          { key: "who", header: "Who", render: (r) => <div className="min-w-0"><p className="font-medium text-foreground">{who(r)}</p><p className="text-xs text-text-secondary">{formatDateTime(r.updated_at)}</p></div> },
          { key: "answers", header: "Answers", render: (r) => <div className="space-y-1 whitespace-pre-wrap text-sm text-text-secondary">{questions.filter((q) => r.answers[q.id]).map((q) => <p key={q.id}>{record.module === "poll" ? null : <span className="text-text-tertiary">{q.text}: </span>}<span className="text-foreground">{cell(r.answers[q.id])}</span></p>)}</div> },
        ]}
      />
      {pages > 1 ? (
        <div className="flex items-center justify-between text-sm text-text-secondary">
          <span className="tabular-nums">Page {page + 1} of {pages}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
            <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
