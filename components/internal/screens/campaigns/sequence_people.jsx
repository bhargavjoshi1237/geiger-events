"use client";

import React, { useEffect, useState } from "react";
import { Loader2, Plus, UserMinus, Users } from "lucide-react";
import { LoadingArea } from "@geiger/ui";
import { toast } from "sonner";

import { DataTable, EmptyState, LoadError, SearchInput, StatusPill, Toolbar } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { SENDING_ON } from "@/lib/campaigns/sending";
import { callJson } from "@/lib/messaging/post_json";
import { listEnrolments, PAGE_SIZE } from "@/lib/supabase/message_sends";
import { AudienceFields, AudiencePreview } from "./audience_fields";
import { formatDateTime } from "./constants";

const STATUS = {
  active: { label: "In progress", variant: "neutral", dotClass: "bg-zinc-400" },
  done: { label: "Finished", variant: "success", dotClass: "bg-emerald-400" },
  stopped: { label: "Left", variant: "outline", dotClass: "bg-zinc-500" },
};

function AddPeopleDialog({ open, onOpenChange, sequence, channel, setup, segments, onAdded }) {
  const [draft, setDraft] = useState({ audience: {}, segmentId: null, eventId: null });
  const [preview, setPreview] = useState({ loading: true });
  const [busy, setBusy] = useState(false);
  const path = `/api/campaigns/sequences/${sequence.id}`;
  const key = JSON.stringify(draft);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    const id = setTimeout(() => {
      setPreview((p) => ({ ...p, loading: true }));
      callJson(path, { body: { ...JSON.parse(key), preview: true } }).then((res) => alive && setPreview({ loading: false, ...res }));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [open, key, path]);

  const add = async () => {
    setBusy(true);
    const res = await callJson(path, { body: draft });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(`${res.added} ${res.added === 1 ? "person" : "people"} added${res.already ? `, ${res.already} already in it` : ""}.`);
    onOpenChange(false);
    return onAdded();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto bg-background">
        <DialogHeader>
          <DialogTitle>Add people</DialogTitle>
          <DialogDescription>They start at the first step. Anyone already in this sequence isn&apos;t added twice.</DialogDescription>
        </DialogHeader>
        <AudienceFields channel={channel} type="sequence" audience={draft.audience} segmentId={draft.segmentId} eventId={draft.eventId} segments={segments} events={setup.events} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} />
        <AudiencePreview preview={preview} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !preview.willGet} onClick={add}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Add People</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SequencePeople({ sequence, steps, dateBased, running, setup, segments }) {
  const [list, setList] = useState(null);
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [tick, setTick] = useState(0);
  const [adding, setAdding] = useState(false);
  const { confirm, dialog } = useConfirm();
  const eventName = (id) => setup.events.find((e) => e.id === id)?.name || "";

  useEffect(() => {
    let alive = true;
    const id = setTimeout(() => listEnrolments(sequence.id, { status, search, page }).then((res) => alive && setList(res || { failed: true, rows: [], total: 0 })), search ? 250 : 0);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [sequence.id, status, search, page, tick]);

  const remove = async (row) => {
    if (!(await confirm({ title: `Take ${row.name || row.email} out?`, description: "They get nothing more from this sequence and can't be added again.", action: "Take Out", destructive: true }))) return;
    const res = await callJson(`/api/campaigns/sequences/${sequence.id}`, { method: "DELETE", body: { personId: row.id } });
    if (res.error) toast.error(res.error);
    else setTick((t) => t + 1);
  };
  const pages = Math.max(1, Math.ceil((list?.total || 0) / PAGE_SIZE));

  return (
    <div className="space-y-4">
      <Toolbar>
        <FilterDropdown value={status} height="h-9" onValueChange={(v) => { setStatus(v); setPage(0); }} options={[{ value: "all", label: "Everyone" }, ...Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }))]} />
        <div className="flex items-center gap-2">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(0); }} placeholder="Search people…" />
          {!dateBased ? <Button variant="outline" disabled={!SENDING_ON || !running} title={running ? undefined : "Switch the sequence on first"} onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add People</Button> : null}
        </div>
      </Toolbar>
      {!list ? <LoadingArea panel label="Loading people" /> : list.failed ? <LoadError what="the people in this sequence" onRetry={() => setTick((t) => t + 1)} /> : (
        <DataTable
          data={list.rows}
          getRowKey={(r) => r.id}
          columns={[
            { key: "person", header: "Person", render: (r) => <div className="min-w-0"><p className="truncate font-medium text-foreground">{r.name || r.email}</p><p className="truncate text-xs text-text-secondary">{[r.name && r.email, eventName(r.event_id)].filter(Boolean).join(" · ")}</p></div> },
            { key: "status", header: "Status", render: (r) => <StatusPill status={r.status} map={STATUS} /> },
            { key: "next", header: "Next", render: (r) => <span className="text-sm text-text-secondary">{r.reason || (r.status === "active" ? `Step ${Math.min(r.step_index + 1, steps)} of ${steps}, ${formatDateTime(r.next_run_at)}` : formatDateTime(r.finished_at))}</span> },
            { key: "actions", header: "", align: "right", render: (r) => (r.status === "active" ? <Button size="icon-sm" variant="ghost" aria-label={`Take ${r.name || r.email} out`} onClick={() => remove(r)}><UserMinus className="h-4 w-4" /></Button> : null) },
          ]}
          empty={<div className="rounded-xl border border-border bg-surface-subtle"><EmptyState icon={Users} title={status !== "all" || search ? "No match" : "Nobody yet"} description={status !== "all" || search ? "Try another filter." : "People appear here once they join."} /></div>}
        />
      )}
      {pages > 1 ? (
        <div className="flex items-center justify-between text-sm text-text-secondary">
          <span className="tabular-nums">Page {page + 1} of {pages}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
            <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        </div>
      ) : null}
      <AddPeopleDialog open={adding} onOpenChange={setAdding} sequence={sequence} channel={sequence.config.steps?.[0]?.channel || "email"} setup={setup} segments={segments} onAdded={() => { setPage(0); setTick((t) => t + 1); }} />
      {dialog}
    </div>
  );
}
