"use client";

import React, { useEffect, useState } from "react";
import { Loader2, Plus, Trash2, UserX } from "lucide-react";
import { LoadingArea } from "@geiger/ui";
import { toast } from "sonner";

import { DataTable, EmptyState, Field, LoadError, SearchInput, SectionCard, Toolbar } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { Textarea } from "@geiger/ui/textarea";
import { reasonLabel } from "@/lib/messaging/people";
import { callJson } from "@/lib/messaging/post_json";
import { listOptouts, PAGE_SIZE } from "@/lib/supabase/message_sends";
import { CHANNEL_MAP, formatDateTime } from "./constants";

function AddDialog({ open, onOpenChange, projectId, onAdded }) {
  const [channel, setChannel] = useState("email");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    const res = await callJson("/api/campaigns/optouts", { body: { projectId, channel, addresses: text.split(/[\n,;]+/).map((v) => v.trim()).filter(Boolean) } });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success(`${res.added} added${res.invalid ? `, ${res.invalid} not recognized` : ""}.`);
    setText("");
    onOpenChange(false);
    return onAdded();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-background">
        <DialogHeader>
          <DialogTitle>Stop writing to someone</DialogTitle>
          <DialogDescription>They&apos;re left out of every campaign, sequence and announcement from now on. Tickets and receipts still reach them.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Channel">
            <Select value={channel} onValueChange={setChannel}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{["email", "sms", "whatsapp"].map((c) => <SelectItem key={c} value={c}>{CHANNEL_MAP[c]?.label || c}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label={channel === "email" ? "Email addresses" : "Phone numbers"} hint="One per line.">
            <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={channel === "email" ? "name@example.com" : "+44 7700 900123"} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={busy || !text.trim()} onClick={add}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Add</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function OptoutsPanel({ projectId }) {
  const [list, setList] = useState(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [tick, setTick] = useState(0);
  const [adding, setAdding] = useState(false);
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    let alive = true;
    const id = setTimeout(() => listOptouts(projectId, { search, page }).then((res) => alive && setList(res || { failed: true, rows: [], total: 0 })), search ? 250 : 0);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [projectId, search, page, tick]);

  const remove = async (row) => {
    if (!(await confirm({ title: `Write to ${row.address} again?`, description: "They can be included in campaigns from now on.", action: "Allow" }))) return;
    const res = await callJson("/api/campaigns/optouts", { method: "DELETE", body: { projectId, id: row.id } });
    if (res.error) toast.error(res.error);
    else setTick((t) => t + 1);
  };
  const pages = Math.max(1, Math.ceil((list?.total || 0) / PAGE_SIZE));

  return (
    <SectionCard title="People you don't write to" description="Anyone who unsubscribed, replied STOP, bounced or reported spam is added here by itself." action={<Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add People</Button>}>
      <div className="space-y-4">
        <Toolbar><SearchInput value={search} onChange={(v) => { setSearch(v); setPage(0); }} placeholder="Search addresses…" /></Toolbar>
        {!list ? <LoadingArea panel label="Loading the list" /> : list.failed ? <LoadError what="this list" onRetry={() => setTick((t) => t + 1)} /> : (
          <DataTable
            data={list.rows}
            getRowKey={(r) => r.id}
            columns={[
              { key: "address", header: "Address", render: (r) => <span className="font-medium text-foreground">{r.address}</span> },
              { key: "channel", header: "Channel", render: (r) => CHANNEL_MAP[r.channel]?.label || r.channel },
              { key: "reason", header: "Why", render: (r) => <span className="text-sm text-text-secondary">{reasonLabel(r.reason)}</span> },
              { key: "when", header: "Since", render: (r) => <span className="text-sm text-text-secondary">{formatDateTime(r.created_at)}</span> },
              { key: "actions", header: "", align: "right", render: (r) => (r.reason === "added_by_team" ? <Button size="icon-sm" variant="ghost" aria-label={`Allow ${r.address} again`} onClick={() => remove(r)}><Trash2 className="h-4 w-4" /></Button> : null) },
            ]}
            empty={<EmptyState icon={UserX} title={search ? "No match" : "Nobody yet"} description={search ? "Try another address." : "People who opt out appear here."} />}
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
      </div>
      <AddDialog open={adding} onOpenChange={setAdding} projectId={projectId} onAdded={() => { setPage(0); setTick((t) => t + 1); }} />
      {dialog}
    </SectionCard>
  );
}
