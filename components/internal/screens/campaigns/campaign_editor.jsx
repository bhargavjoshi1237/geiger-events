"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, BarChart3, CalendarClock, Eye, FlaskConical, Loader2, Mail, Pause, Play, Send, Square, Undo2, Users } from "lucide-react";

import { EditorShell } from "@/components/internal/shared/editor_shell";
import { Field, InlineTitleInput, SectionCard, SettingRow, SettingsList, StatusPill } from "@/components/internal/shared/screen_kit";
import { useConfirm, useUnsavedGuard } from "@/components/internal/shared/use_confirm";
import { Badge } from "@geiger/ui/badge";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { campaignProblems } from "@/lib/campaigns/check";
import { SENDING_ON } from "@/lib/campaigns/sending";
import { toBlocks } from "@/lib/messaging/render";
import { campaignAction } from "@/lib/supabase/campaigns";
import { AudienceFields, useAudiencePreview } from "./audience_fields";
import { SendingOff } from "./campaigns_kit";
import { AB_METRIC_OPTIONS, CAMPAIGN_STATUS_MAP, CHANNEL_MAP, TYPE_MAP, defaultAb, defaultContent, formatDateTime } from "./constants";
import { EmailComposer, EmailPreview, TaggedInput } from "./message_composer";
import { ResultsPanel } from "./results_panel";
import { describeSchedule, ScheduleFields } from "./schedule_fields";
import { TextComposer } from "./text_composer";

const n = (v) => Number(v || 0).toLocaleString("en-US");

function Problems({ items }) {
  if (!items.length) return null;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-subtle px-4 py-3">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-text-tertiary" />
      <div className="text-sm text-text-secondary">
        <p className="font-medium text-foreground">Before this can go out</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">{items.map((p) => <li key={p}>{p}</li>)}</ul>
      </div>
    </div>
  );
}

export function CampaignEditor({ campaign, setup, segments, templates, onBack, onSave, onServer }) {
  const { projectId, sender, texting, events, tags } = setup;
  const { channel, type, status } = campaign;
  const isEmail = channel === "email";
  const invite = type === "invite";
  // Marked "sent" before the app could send: there is nobody behind it.
  const neverSent = status === "sent" && !campaign.expandedAt;
  const started = Boolean(campaign.expandedAt) || status === "sending";
  const readOnly = status !== "draft";

  const [draft, setDraft] = useState(() => ({
    name: campaign.name,
    segmentId: campaign.segmentId,
    eventId: campaign.eventId,
    audience: campaign.audience || {},
    content: { ...defaultContent(channel), ...campaign.content },
    ab: { ...defaultAb(), ...campaign.ab },
    schedule: campaign.schedule?.mode ? campaign.schedule : { mode: type === "reminder" ? "before_event" : "now", ...(type === "reminder" ? { minutes: 1440 } : {}) },
  }));
  const editKey = JSON.stringify(draft);
  const [savedKey, setSavedKey] = useState(editKey);
  const [busy, setBusy] = useState("");
  const dirty = editKey !== savedKey;
  const { leave, dialog } = useUnsavedGuard(dirty);
  const { confirm, dialog: confirmDialog } = useConfirm();

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const setContent = (patch) => setDraft((d) => ({ ...d, content: { ...d.content, ...patch } }));
  const setAb = (patch) => setDraft((d) => ({ ...d, ab: { ...d.ab, ...patch } }));

  const preview = useAudiencePreview({ projectId, channel, type, audience: draft.audience, segmentId: draft.segmentId, eventId: draft.eventId }, !started);
  const event = events.find((e) => e.id === draft.eventId) || null;
  const problems = readOnly ? [] : campaignProblems({ channel, type, ...draft }, { sender, texting });
  const ChannelIcon = CHANNEL_MAP[channel]?.icon || Mail;

  const save = async ({ quiet = false } = {}) => {
    const ok = await onSave(campaign.id, { ...draft, name: draft.name.trim() || "Untitled campaign" }, { quiet });
    if (ok) setSavedKey(editKey);
    return ok;
  };

  const act = async (action, body, done) => {
    setBusy(action);
    const res = await campaignAction(campaign.id, action, body);
    setBusy("");
    if (res.error) {
      toast.error(res.error);
      return;
    }
    onServer(res.campaign);
    if (done) toast.success(typeof done === "function" ? done(res) : done);
  };

  const saveThen = async (action, body, done) => {
    if (problems.length) {
      toast.error(problems[0]);
      return;
    }
    setBusy(action);
    const ok = !dirty || (await save({ quiet: true }));
    setBusy("");
    if (ok) await act(action, body, done);
  };

  const send = async () => {
    if (problems.length) return toast.error(problems[0]);
    if (preview.willGet === 0) return toast.error("Nobody on this list can be sent this yet.");
    const yes = await confirm({
      title: preview.willGet ? `Send to ${n(preview.willGet)} ${preview.willGet === 1 ? "person" : "people"} now?` : "Send this now?",
      description: "It starts straight away. You can pause it, but messages that have left can't be taken back.",
      action: "Send Now",
    });
    return yes ? saveThen("send", {}, "It's on its way.") : undefined;
  };

  const icon = (key, Icon) => (busy === key ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />);
  const actions = (
    <>
      {!readOnly ? (
        <>
          {isEmail ? <Button variant="outline" disabled={!SENDING_ON || Boolean(busy)} onClick={() => saveThen("test", {}, (res) => `Test sent to ${res.test.to}.`)}>{icon("test", Eye)} Send Me A Test</Button> : null}
          <Button variant="outline" disabled={Boolean(busy) || !dirty} onClick={async () => { setBusy("save"); await save(); setBusy(""); }}>{busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save Draft</Button>
          {draft.schedule.mode === "now" ? (
            <Button disabled={!SENDING_ON || Boolean(busy)} onClick={send}>{icon("send", Send)} Send Now</Button>
          ) : (
            <Button disabled={!SENDING_ON || Boolean(busy)} onClick={() => saveThen("schedule", { schedule: draft.schedule }, "Scheduled.")}>{icon("schedule", CalendarClock)} Schedule</Button>
          )}
        </>
      ) : null}
      {status === "scheduled" ? <Button variant="outline" disabled={Boolean(busy)} onClick={() => act("unschedule", {}, "Back to a draft.")}>{icon("unschedule", Undo2)} Unschedule</Button> : null}
      {status === "sending" ? <Button variant="outline" disabled={Boolean(busy)} onClick={() => act("pause", {}, "Paused.")}>{icon("pause", Pause)} Pause</Button> : null}
      {status === "paused" && campaign.expandedAt ? (
        <>
          <Button variant="outline" disabled={!SENDING_ON || Boolean(busy)} onClick={async () => { if (await confirm({ title: "Stop this campaign?", description: "People who are still waiting won't get it. This can't be undone.", action: "Stop It", destructive: true })) act("stop", {}, "Stopped."); }}>{icon("stop", Square)} Stop</Button>
          <Button disabled={!SENDING_ON || Boolean(busy)} onClick={() => act("resume", {}, "It's going out again.")}>{icon("resume", Play)} Resume</Button>
        </>
      ) : null}
      {(status === "paused" && !campaign.expandedAt) || neverSent ? <Button variant="outline" disabled={Boolean(busy)} onClick={() => act("draft", {}, "Back to a draft.")}>{icon("draft", Undo2)} Back To Draft</Button> : null}
      {status === "sent" && isEmail && campaign.metrics?.failed ? <Button variant="outline" disabled={!SENDING_ON || Boolean(busy)} onClick={() => act("retry", {}, "Trying the failed ones again.")}>{icon("retry", Send)} Retry Failed</Button> : null}
    </>
  );

  const nav = [
    ...(started ? [{ key: "results", label: "Results", icon: BarChart3, desc: "What happened to each person's message." }] : []),
    { key: "audience", label: "Audience", icon: Users, desc: "Who this goes to, and who is left out." },
    { key: "content", label: "Content", icon: Mail, desc: "What people receive. Tags like {{first_name}} are filled in for each person." },
    ...(isEmail ? [{ key: "preview", label: "Preview", icon: Eye, desc: "How it looks to a made-up reader called Alex." }] : []),
    { key: "schedule", label: "Schedule", icon: CalendarClock, desc: "Send it yourself, or have it go out on its own." },
    ...(isEmail || channel === "sms" ? [{ key: "ab", label: "A/B Test", icon: FlaskConical, desc: "Send two versions and see which does better." }] : []),
  ];

  const loadTemplate = (id) => {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    const c = t.config || {};
    setContent({ templateId: id, subject: c.subject || draft.content.subject, previewText: c.previewText || draft.content.previewText, blocks: toBlocks(c).map((b) => ({ ...b, id: crypto.randomUUID() })), body: c.body || "", greeting: Boolean(c.greeting) });
    toast.success(`Loaded "${t.name}".`);
  };
  const usable = templates.filter((t) => t.active);

  return (
    <>
      <EditorShell
        back={{ label: "Back", onClick: () => leave(onBack) }}
        title={<InlineTitleInput value={draft.name} onChange={(e) => set({ name: e.target.value })} disabled={readOnly} aria-label="Campaign name" placeholder="Untitled campaign" className="text-2xl font-semibold tracking-tight text-foreground md:text-3xl" />}
        badges={
          <>
            <StatusPill status={neverSent ? "draft" : status} map={neverSent ? { draft: { label: "Never sent", variant: "outline", dotClass: "bg-zinc-500" } } : CAMPAIGN_STATUS_MAP} />
            <Badge variant="neutral"><ChannelIcon className="h-3 w-3" /> {CHANNEL_MAP[channel]?.label || channel}</Badge>
            <Badge variant="neutral">{TYPE_MAP[type]?.label || type}</Badge>
            {SENDING_ON && status === "scheduled" && campaign.scheduledAt ? <span className="text-xs text-text-tertiary">Goes out {formatDateTime(campaign.scheduledAt)}{describeSchedule(campaign.schedule) ? `, ${describeSchedule(campaign.schedule)}` : ""}</span> : null}
            {status === "sent" && campaign.sentAt && !neverSent ? <span className="text-xs text-text-tertiary">Finished {formatDateTime(campaign.sentAt)}</span> : null}
          </>
        }
        actions={actions}
        nav={nav}
        defaultSection={started ? "results" : "audience"}
        after={<>{dialog}{confirmDialog}</>}
      >
        {({ active }) => (
          <div className="space-y-6">
            <SendingOff />
            {neverSent ? <p className="rounded-xl border border-border bg-surface-subtle px-4 py-3 text-sm text-text-secondary">This was marked as sent before Geiger Events could send campaigns. Nobody received it.{SENDING_ON ? " Move it back to draft to send it for real." : " Move it back to draft to change it."}</p> : null}
            {campaign.error ? <p role="status" className="rounded-xl border border-border bg-surface-subtle px-4 py-3 text-sm text-foreground">{campaign.error}</p> : null}
            {!readOnly && active !== "preview" ? <Problems items={problems} /> : null}

            {active === "results" ? <ResultsPanel projectId={projectId} source="campaign" sourceId={campaign.id} channel={channel} invite={invite} ab={campaign.ab} live={status === "sending"} /> : null}

            {active === "audience" ? (
              <SectionCard>
                <AudienceFields channel={channel} type={type} audience={draft.audience} segmentId={draft.segmentId} eventId={draft.eventId} segments={segments} events={events} disabled={readOnly} preview={started ? null : preview} onChange={set} />
              </SectionCard>
            ) : null}

            {active === "content" ? (
              isEmail ? (
                <EmailComposer
                  content={draft.content}
                  onChange={setContent}
                  disabled={readOnly}
                  contactTags={tags}
                  action={usable.length && !readOnly ? (
                    <Select value="" onValueChange={loadTemplate}>
                      <SelectTrigger aria-label="Use a template" className="h-9 w-44 bg-surface-card"><SelectValue placeholder="Use a template" /></SelectTrigger>
                      <SelectContent>{usable.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
                    </Select>
                  ) : null}
                />
              ) : <TextComposer channel={channel} projectId={projectId} content={draft.content} onChange={setContent} invite={invite} disabled={readOnly} />
            ) : null}

            {active === "preview" ? <EmailPreview content={draft.content} sender={sender || {}} event={event} invite={invite} /> : null}

            {active === "schedule" ? <SectionCard><ScheduleFields schedule={draft.schedule} event={event} disabled={readOnly} onChange={(schedule) => set({ schedule })} /></SectionCard> : null}

            {active === "ab" ? (
              <SectionCard>
                <SettingsList>
                  <SettingRow title="Send two versions" description="Each person gets one of them, always the same one." checked={Boolean(draft.ab.enabled)} disabled={readOnly} onCheckedChange={(enabled) => setAb({ enabled })} />
                </SettingsList>
                {draft.ab.enabled ? (
                  <div className="mt-4 space-y-4 border-t border-border pt-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Share that gets version A" hint="In percent. Everyone else gets version B.">
                        <Input type="number" min={5} max={95} value={draft.ab.split} disabled={readOnly} onChange={(e) => setAb({ split: Math.min(95, Math.max(0, Number(e.target.value) || 0)) })} onBlur={() => setAb({ split: Math.max(5, draft.ab.split) })} className="bg-surface-card tabular-nums" />
                      </Field>
                      {isEmail ? (
                        <Field label="Compare by">
                          <Select value={draft.ab.metric} disabled={readOnly} onValueChange={(metric) => setAb({ metric })}>
                            <SelectTrigger className="bg-surface-card"><SelectValue /></SelectTrigger>
                            <SelectContent>{AB_METRIC_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                          </Select>
                        </Field>
                      ) : null}
                    </div>
                    <p className="text-sm text-text-secondary">{isEmail ? "Version A is what you wrote under Content. Leave a field empty to keep it the same in version B." : "Version A is what you wrote under Content. Texts have no open or click counts, so compare replies and sales yourself."}</p>
                    {isEmail ? <Field label="Version B subject"><TaggedInput value={draft.ab.variantB?.subject} disabled={readOnly} onChange={(subject) => setAb({ variantB: { ...draft.ab.variantB, subject } })} placeholder="Another subject line" /></Field> : null}
                    <Field label={isEmail ? "Version B text" : "Version B message"}><TaggedInput rows={isEmail ? 6 : 3} value={draft.ab.variantB?.body} disabled={readOnly} onChange={(body) => setAb({ variantB: { ...draft.ab.variantB, body } })} placeholder={isEmail ? "Replaces the whole email for version B" : "Another way to say it"} /></Field>
                  </div>
                ) : null}
              </SectionCard>
            ) : null}
          </div>
        )}
      </EditorShell>
    </>
  );
}

export default CampaignEditor;
