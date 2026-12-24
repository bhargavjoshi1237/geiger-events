"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Award, Check, ExternalLink, Loader2 } from "lucide-react";

import { ActionMenu, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, LogoLoading, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from "@geiger/ui";
import { Field, SettingRow, SettingsList } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { useProject } from "@/context/project-context";
import { CERTIFICATE_RULES, ruleSentence } from "@/lib/conference/certificates";
import { publicEventUrl } from "@/lib/events/public_url";
import { callJson } from "@/lib/messaging/post_json";
import { conferenceApi } from "@/lib/supabase/conference";
import { listEvents } from "@/lib/supabase/events";

const outline = "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground";

// Which event and which check-ins earn this certificate.
export function CertificateRule({ record, patch }) {
  const { projectId } = useProject();
  const [data, setData] = useState(null);
  const config = record.config || {};
  const rule = config.rule || "event";
  useEffect(() => {
    let alive = true;
    Promise.all([listEvents(projectId), conferenceApi.list(projectId, "session")]).then(([events, sessions]) => alive && setData({ events: events || [], sessions: sessions || [] }));
    return () => {
      alive = false;
    };
  }, [projectId]);
  if (!data) return <div className="py-6"><LogoLoading size={36} label="Loading events" /></div>;
  const set = (change) => patch({ config: { ...config, ...change } });
  const sessions = data.sessions.filter((s) => s.config?.eventId === config.eventId);
  const chosen = (config.sessionIds || []).filter((id) => sessions.some((s) => s.id === id));
  const uncounted = sessions.filter((s) => chosen.includes(s.id) && !s.config?.checkIn);
  return (
    <div className="space-y-4">
      <Field label="Event">
        <Select value={config.eventId || ""} onValueChange={(eventId) => set({ eventId, sessionIds: [] })}>
          <SelectTrigger aria-label="Event"><SelectValue placeholder="Choose an event" /></SelectTrigger>
          <SelectContent>{data.events.map((e) => <SelectItem key={e.id} value={e.id}>{e.name || "Untitled event"}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label="Who earns it">
        <Select value={rule} onValueChange={(value) => set({ rule: value })}>
          <SelectTrigger aria-label="Who earns it"><SelectValue /></SelectTrigger>
          <SelectContent>{CERTIFICATE_RULES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      {rule !== "event" ? (
        <Field label={rule === "hours" ? "Sessions that count" : "Sessions"} hint={rule === "hours" ? "Leave them all off to count every session with credit hours." : undefined}>
          {sessions.length ? (
            <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-surface-card">
              {sessions.map((s) => (
                <li key={s.id}>
                  <label htmlFor={`cert-${s.id}`} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm text-foreground">
                    <Checkbox id={`cert-${s.id}`} checked={chosen.includes(s.id)} onCheckedChange={(v) => set({ sessionIds: v === true ? [...chosen, s.id] : chosen.filter((id) => id !== s.id) })} />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <span className="shrink-0 text-xs tabular-nums text-text-secondary">{Number(s.config?.creditHours) > 0 ? `${s.config.creditHours} h` : "no hours"}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-text-secondary">{config.eventId ? "This event has no sessions in Agenda Builder yet." : "Choose an event first."}</p>}
        </Field>
      ) : null}
      {rule !== "event" && uncounted.length ? <p className="text-sm text-text-secondary">Turn on “Check people in to this session” for {uncounted.map((s) => s.name).join(", ")}, or nobody can earn it there.</p> : null}
      {rule === "hours" ? <Field label="Hours needed" htmlFor="cert-min"><Input id="cert-min" type="number" min="0" step="0.25" inputMode="decimal" value={config.minHours ?? ""} onChange={(e) => set({ minHours: e.target.value })} placeholder="e.g. 6" /></Field>
        : <Field label="Credit hours on the certificate" hint="Optional" htmlFor="cert-hours"><Input id="cert-hours" type="number" min="0" step="0.25" inputMode="decimal" value={config.creditHours || ""} onChange={(e) => set({ creditHours: e.target.value })} placeholder="e.g. 8" /></Field>}
      <SettingsList><SettingRow icon={Award} title="Issue it by itself the day after the event" description="Works while the certificate is Active. You can still issue by hand." checked={config.autoIssue === true} onCheckedChange={(autoIssue) => set({ autoIssue })} /></SettingsList>
    </div>
  );
}

// Who earned it, who has it, and handing it out.
export function CertificateIssue({ record }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState("");
  const [revoking, setRevoking] = useState(null);
  const [reason, setReason] = useState("");
  const { confirm, dialog } = useConfirm();
  const call = (body) => callJson("/api/conference/certificates", { body: { id: record.id, ...body } });
  const saved = JSON.stringify([record.status, record.config]);
  useEffect(() => {
    let alive = true;
    callJson("/api/conference/certificates", { body: { id: record.id, action: "check" } }).then((res) => alive && setState(res.error ? { problem: res.error, issued: [], waiting: [] } : res.state));
    return () => {
      alive = false;
    };
  }, [record.id, saved]);
  if (!state) return <div className="py-6"><LogoLoading size={36} label="Checking who earned it" /></div>;

  const issue = async () => {
    if (!(await confirm({ title: `Issue ${state.waitingCount} ${state.waitingCount === 1 ? "certificate" : "certificates"}?`, description: "Each person gets an email within a few minutes. The saved version of this certificate is used.", action: "Issue" }))) return;
    setBusy("issue");
    const res = await call({ action: "issue" });
    setBusy("");
    if (res.error) return toast.error(res.error);
    setState(res.state);
    toast.success(`${res.issued} issued.`);
  };
  const revoke = async () => {
    setBusy("revoke");
    const res = await call({ action: "revoke", certificateId: revoking.id, reason });
    setBusy("");
    if (res.error) return toast.error(res.error);
    setState(res.state);
    setRevoking(null);
    setReason("");
    toast.success("Revoked. Its page says so now.");
  };
  const email = async (c) => {
    const res = await call({ action: "email", certificateId: c.id });
    if (res.error) toast.error(res.error);
    else toast.success("It goes out in the next few minutes.");
  };
  return (
    <div className="space-y-5">
      {state.problem ? <p className="text-sm text-text-secondary">{state.problem}</p> : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface-card p-4">
          <div>
            <p className="text-sm font-medium text-foreground">{state.waitingCount ? `${state.waitingCount} ${state.waitingCount === 1 ? "person has" : "people have"} earned it and not received it` : state.earned ? "Everyone who earned it has it" : "Nobody has earned it yet"}</p>
            <p className="text-xs text-text-secondary">{ruleSentence(record.config, (record.config?.sessionIds || []).length)}. {state.checkedIn} checked in so far.</p>
          </div>
          <Button disabled={!state.waitingCount || Boolean(busy) || record.status !== "Active"} onClick={issue}>{busy === "issue" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Issue</Button>
        </div>
      )}
      {record.status !== "Active" ? <p className="text-xs text-text-tertiary">Set the status to Active and save before issuing.</p> : null}
      {state.issued.length ? (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface-card">
          {state.issued.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{c.holder}{c.revoked_at ? <span className="font-normal text-text-tertiary"> (revoked)</span> : null}</p>
                <p className="truncate text-xs text-text-secondary">{c.email} · <span className="font-mono">{c.code}</span> · {c.revoked_at ? c.revoked_reason : c.mailed_at ? "emailed" : "email waiting"}</p>
              </div>
              <ActionMenu label={`Actions for ${c.holder}`} items={[
                { icon: ExternalLink, label: "Open its page", onSelect: () => window.open(`${publicEventUrl(c.event_id)}/verify/${c.code}`, "_blank", "noopener") },
                ...(c.revoked_at ? [] : [{ label: "Email it again", onSelect: () => email(c) }, { separator: true }, { label: "Revoke…", variant: "destructive", onSelect: () => setRevoking(c) }]),
              ]} />
            </li>
          ))}
        </ul>
      ) : null}
      <Dialog open={Boolean(revoking)} onOpenChange={(o) => !o && setRevoking(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Revoke this certificate?</DialogTitle><DialogDescription>Its page and PDF stop working as proof. Anyone checking the code sees the reason.</DialogDescription></DialogHeader>
          <Field label="Reason" htmlFor="revoke-why"><Textarea id="revoke-why" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <DialogFooter><Button variant="ghost" className={outline} onClick={() => setRevoking(null)}>Cancel</Button><Button variant="destructive" disabled={!reason.trim() || busy === "revoke"} onClick={revoke}>{busy === "revoke" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Revoke</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      {dialog}
    </div>
  );
}
