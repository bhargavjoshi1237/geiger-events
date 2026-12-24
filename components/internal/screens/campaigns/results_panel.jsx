"use client";

import React, { useEffect, useMemo, useState } from "react";
import { RefreshCw, Users } from "lucide-react";
import { LoadingArea } from "@geiger/ui";

import { DataTable, EmptyState, LoadError, SearchInput, SectionCard, StatsBar, StatusPill, Toolbar } from "@/components/internal/shared/screen_kit";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { Button } from "@geiger/ui/button";
import { reasonLabel } from "@/lib/messaging/people";
import { abWinner } from "@/lib/messaging/rules";
import { listRecipients, messageReasons, messageStats, PAGE_SIZE, sumStats } from "@/lib/supabase/message_sends";
import { formatDateTime } from "./constants";

const STATUS = {
  queued: { label: "Waiting", variant: "neutral", dotClass: "bg-zinc-400" },
  sending: { label: "Sending", variant: "neutral", dotClass: "bg-zinc-400" },
  sent: { label: "Sent", variant: "success", dotClass: "bg-emerald-400" },
  failed: { label: "Failed", variant: "destructive", dotClass: "bg-red-400" },
  skipped: { label: "Left out", variant: "outline", dotClass: "bg-zinc-500" },
};
const ANSWER = { yes: "Yes", no: "No", maybe: "Maybe" };
const n = (v) => Number(v || 0).toLocaleString("en-US");
const rate = (part, of) => (of ? `${Math.round((part / of) * 100)}%` : "");

function what(r) {
  if (r.status === "failed" || r.status === "skipped") return reasonLabel(r.reason);
  if (r.unsubscribed_at) return "Unsubscribed";
  if (r.complained_at) return "Marked as spam";
  if (r.bounced_at) return "Bounced";
  if (r.clicked_at) return "Clicked a link";
  if (r.opened_at) return "Opened";
  if (r.delivered_at) return "Delivered";
  return r.status === "sent" ? `Sent ${formatDateTime(r.sent_at)}` : r.reason ? `Trying again. ${r.reason}` : "";
}

// Real results: a number per outcome and a row per person. `live` refreshes while messages are still going out.
export function ResultsPanel({ projectId, source, sourceId, channel = "email", invite = false, ab = null, live = false, onStats }) {
  const [stats, setStats] = useState(null);
  const [reasons, setReasons] = useState([]);
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(() => setTick((t) => t + 1), 8000);
    return () => clearInterval(id);
  }, [live]);

  useEffect(() => {
    let alive = true;
    Promise.all([messageStats(projectId, source, [sourceId]), messageReasons(projectId, source, sourceId)]).then(([rows, why]) => {
      if (!alive) return;
      setFailed(!rows);
      setStats(rows);
      setReasons(why || []);
      if (rows) onStats?.(sumStats(rows).get(sourceId) || null);
    });
    return () => {
      alive = false;
    };
  }, [projectId, source, sourceId, tick, onStats]);

  useEffect(() => {
    let alive = true;
    const id = setTimeout(() => {
      listRecipients({ source, sourceId, filter, search, page }).then((res) => alive && setList(res || { rows: [], total: 0, failed: true }));
    }, search ? 250 : 0);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [source, sourceId, filter, search, page, tick]);

  const total = useMemo(() => sumStats(stats).get(sourceId) || {}, [stats, sourceId]);
  const tracked = channel === "email";
  const tiles = [
    { label: "Sent", value: n(total.sent) },
    { label: "Waiting", value: n(total.queued) },
    { label: "Failed", value: n(total.failed) },
    { label: "Left out", value: n(total.skipped) },
    ...(tracked ? [
      { label: "Opened", value: n(total.opened), footer: rate(total.opened, total.sent) },
      { label: "Clicked", value: n(total.clicked), footer: rate(total.clicked, total.sent) },
      { label: "Bounced", value: n(total.bounced) },
      { label: "Unsubscribed", value: n(total.unsubscribed) },
    ] : []),
    ...(invite ? [{ label: "Yes", value: n(total.yes) }, { label: "Maybe", value: n(total.maybe) }, { label: "No", value: n(total.no) }, { label: "No answer", value: n(Math.max(0, (total.sent || 0) - (total.yes || 0) - (total.maybe || 0) - (total.no || 0))) }] : []),
  ];

  if (failed) return <LoadError what="the results" onRetry={() => setTick((t) => t + 1)} />;
  if (!stats) return <LoadingArea panel label="Loading results" />;

  const variants = ["A", "B"].map((v) => sumStats(stats.filter((r) => r.variant === v), () => v).get(v)).map((s, i) => ({ variant: "AB"[i], ...(s || {}) }));
  const winner = ab?.enabled ? abWinner(variants, ab.metric) : null;
  const pages = Math.max(1, Math.ceil((list?.total || 0) / PAGE_SIZE));
  const pick = (setter) => (v) => {
    setter(v);
    setPage(0);
  };

  return (
    <div className="space-y-6">
      <StatsBar stats={tiles} />
      {tracked ? <p className="text-xs text-text-tertiary">Opens are an estimate: some mail apps open every message by themselves, and others block it. Bounces appear once delivery reports reach Geiger Events.</p> : null}

      {ab?.enabled && variants.some((v) => v.people) ? (
        <SectionCard title="A/B test" description={winner ? `Version ${winner} has the better ${ab.metric === "clicks" ? "click" : "open"} rate so far.` : "No version is ahead yet."}>
          <div className="grid gap-3 sm:grid-cols-2">
            {variants.map((v) => (
              <div key={v.variant} className="rounded-lg border border-border bg-surface-card p-4">
                <p className="text-sm font-medium text-foreground">Version {v.variant}</p>
                <p className="mt-1 text-sm tabular-nums text-text-secondary">{n(v.sent)} sent · {rate(v.opened, v.sent) || "0%"} opened · {rate(v.clicked, v.sent) || "0%"} clicked</p>
              </div>
            ))}
          </div>
        </SectionCard>
      ) : null}

      {reasons.length ? (
        <SectionCard title="Why people were left out or failed">
          <ul className="space-y-1.5 text-sm">
            {reasons.slice(0, 8).map((r) => (
              <li key={`${r.status}-${r.reason}`} className="flex justify-between gap-4">
                <span className="text-text-secondary">{reasonLabel(r.reason)}</span>
                <span className="tabular-nums text-foreground">{n(r.people)}</span>
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}

      <Toolbar>
        <FilterDropdown
          value={filter}
          onValueChange={pick(setFilter)}
          height="h-9"
          options={[
            { value: "all", label: "Everyone" }, { value: "sent", label: "Sent" }, { value: "queued", label: "Waiting" }, { value: "failed", label: "Failed" }, { value: "skipped", label: "Left out" },
            ...(tracked ? [{ value: "opened", label: "Opened" }, { value: "clicked", label: "Clicked" }] : []),
            ...(invite ? [{ value: "yes", label: "Said yes" }, { value: "maybe", label: "Said maybe" }, { value: "no", label: "Said no" }] : []),
          ]}
        />
        <div className="flex items-center gap-2">
          <SearchInput value={search} onChange={pick(setSearch)} placeholder="Search people…" />
          <Button size="icon" variant="outline" aria-label="Refresh" onClick={() => setTick((t) => t + 1)}><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </Toolbar>
      {!list ? (
        <LoadingArea panel label="Loading people" />
      ) : list.failed ? (
        <LoadError what="the people" onRetry={() => setTick((t) => t + 1)} />
      ) : (
        <>
          <DataTable
            data={list.rows}
            getRowKey={(r) => r.id}
            columns={[
              { key: "person", header: "Person", render: (r) => <div className="min-w-0"><p className="truncate font-medium text-foreground">{r.name || r.address || "No name"}</p>{r.name && r.address ? <p className="truncate text-xs text-text-secondary">{r.address}</p> : null}</div> },
              { key: "status", header: "Status", render: (r) => <StatusPill status={r.status} map={STATUS} /> },
              { key: "what", header: "What happened", render: (r) => <span className="text-sm text-text-secondary">{what(r)}</span> },
              ...(ab?.enabled ? [{ key: "variant", header: "Version", render: (r) => r.variant || "" }] : []),
              ...(invite ? [{ key: "response", header: "Answer", render: (r) => ANSWER[r.response] || <span className="text-text-tertiary">None yet</span> }] : []),
            ]}
            empty={<div className="rounded-xl border border-border bg-surface-subtle"><EmptyState icon={Users} title="Nobody here" description={filter !== "all" || search ? "Try another filter." : "People appear here once this starts going out."} /></div>}
          />
          {pages > 1 ? (
            <div className="flex items-center justify-between text-sm text-text-secondary">
              <span className="tabular-nums">Page {page + 1} of {n(pages)} · {n(list.total)} people</span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
