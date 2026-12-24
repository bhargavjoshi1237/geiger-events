"use client";

import React, { useState } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";

import { formatDateTime } from "@/components/internal/screens/campaigns/constants";
import { ResultsPanel } from "@/components/internal/screens/campaigns/results_panel";
import { useMessagingSetup } from "@/components/internal/screens/campaigns/use_messaging_setup";
import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { Button } from "@geiger/ui/button";
import { Checkbox } from "@geiger/ui/checkbox";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import { fromLocalInput, toLocalInput } from "@/components/internal/screens/campaigns/schedule_fields";
import { describeSpec } from "@/lib/audience/resolve";
import { channelsOf, withChannels } from "@/lib/community/channels";

const LATE_MS = 48 * 3600000;
const missing = (record) => (!record.name.trim() ? "Give it a title." : !String(record.config.body || "").trim() ? "Write the message." : "");

// Sends, schedules or takes back an announcement. The server does the sending once the status is saved.
export function AnnounceBar({ record, commit }) {
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirm();
  const channels = channelsOf(record.config);
  const when = record.config.scheduledFor;
  const problem = missing(record);
  const upcoming = when && new Date(when) > new Date();
  const missed = record.status === "Scheduled" && when && new Date() - new Date(when) > LATE_MS;

  const set = async (status, message) => {
    setBusy(true);
    if (await commit({ status })) toast.success(message);
    setBusy(false);
  };
  const sendNow = async () => {
    const by = channels.map((ch) => (ch === "email" ? "email" : "text")).join(" and ");
    if (await confirm({ title: "Send this announcement?", description: `${describeSpec(record.config.audience)} will see it in the guest portal and get a notification${by ? `, and it goes out by ${by}` : ""}. It can't be unsent.`, action: "Send" })) await set("Sent", "On its way.");
  };

  const say = record.status === "Sent" ? "Sent. Editing the text changes it in the guest portal only."
    : missed ? `It was due ${formatDateTime(when)} and didn't go out. Send it now, or pick a new time.`
    : record.status === "Scheduled" ? `Goes out ${formatDateTime(when)}.` : problem || "A draft. Nobody has seen it yet.";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle px-4 py-3">
      <p className="min-w-0 flex-1 basis-64 text-sm text-text-secondary">{say}</p>
      {record.status !== "Sent" ? (
        <div className="flex flex-wrap gap-2">
          {record.status === "Scheduled" ? <Button size="sm" variant="outline" disabled={busy} onClick={() => set("Draft", "Back to a draft.")}>Cancel Schedule</Button>
            : <Button size="sm" variant="outline" disabled={busy || Boolean(problem) || !upcoming} title={upcoming ? undefined : "Pick a time first"} onClick={() => set("Scheduled", `Goes out ${formatDateTime(when)}.`)}>Schedule</Button>}
          <Button size="sm" disabled={busy || Boolean(problem)} onClick={sendNow}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send Now</Button>
        </div>
      ) : null}
      {dialog}
    </div>
  );
}

export function AnnounceMessage({ record, patch }) {
  const { texting, loading } = useMessagingSetup();
  const set = (config) => patch({ config: { ...record.config, ...config } });
  const channels = channelsOf(record.config);
  const sent = record.status === "Sent";
  const toggle = (channel, on) => patch({ config: withChannels(record.config, on ? [...channels, channel] : channels.filter((c) => c !== channel)) });
  const canText = Boolean(texting?.connected && texting?.smsFrom);
  return (
    <div className="space-y-6">
      <SectionCard>
        <div className="grid gap-4">
          <Field label="Title"><Input value={record.name} onChange={(e) => patch({ name: e.target.value })} className="bg-surface-card" /></Field>
          <Field label="Message"><Textarea rows={6} value={record.config.body || ""} onChange={(e) => set({ body: e.target.value })} className="bg-surface-card" /></Field>
        </div>
      </SectionCard>
      <SectionCard title="How it reaches people" description="It always shows in the guest portal, with a notification for people who turned those on.">
        <div className="space-y-3">
          {[["email", "Also by email", "With an unsubscribe link. People who opted out are left out."], ["sms", "Also by text", loading || canText ? "Only to people who agreed to texts. Sent from your Twilio account, which charges you for each." : "Connect Twilio in SMS & WhatsApp settings first."]].map(([key, label, hint]) => (
            <label key={key} className="flex items-start gap-3 text-sm">
              <Checkbox className="mt-0.5" checked={channels.includes(key)} disabled={sent || (key === "sms" && !canText && !channels.includes("sms"))} onCheckedChange={(on) => toggle(key, on === true)} />
              <span><span className="font-medium text-foreground">{label}</span><span className="block text-text-secondary">{hint}</span></span>
            </label>
          ))}
        </div>
      </SectionCard>
      {sent ? null : (
        <SectionCard title="Schedule" description="Leave it empty to send by hand. Your own time zone.">
          <Input type="datetime-local" aria-label="Send at" disabled={record.status === "Scheduled"} value={record.config.scheduledFor ? toLocalInput(record.config.scheduledFor) : ""} onChange={(e) => set({ scheduledFor: fromLocalInput(e.target.value) || "" })} className="w-full bg-surface-card sm:w-64" />
        </SectionCard>
      )}
    </div>
  );
}

export function AnnounceResults({ record }) {
  const [channel] = channelsOf(record.config);
  if (record.status !== "Sent" || !channel) return <p className="rounded-xl border border-border bg-surface-subtle px-4 py-3 text-sm text-text-secondary">{record.status === "Sent" ? "This went to the guest portal and as notifications only, so there's no list of emails or texts." : "Results appear once it's sent."}</p>;
  return <ResultsPanel projectId={record.projectId} source="announcement" sourceId={record.id} channel={channel} />;
}
