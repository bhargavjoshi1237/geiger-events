"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, BarChart3, ChevronDown, Copy, ListOrdered, Loader2, Pencil, Plus, Trash2, Users, Workflow, Zap } from "lucide-react";
import { LogoLoading } from "@geiger/ui";
import { toast } from "sonner";

import { EditorShell } from "@/components/internal/shared/editor_shell";
import { DataTable, EmptyState, Field, InlineTitleInput, LoadError, ScreenHeader, SectionCard, StatusPill, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { useConfirm, useUnsavedGuard } from "@/components/internal/shared/use_confirm";
import { ActionMenu } from "@geiger/ui/action-menu";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { SENDING_ON } from "@/lib/campaigns/sending";
import { toBlocks } from "@/lib/messaging/render";
import { defaultSequenceConfig, SEQUENCE_TRIGGERS, sequenceProblems } from "@/lib/sequences/check";
import { createAsset, listAssets, softDeleteAsset, updateAsset } from "@/lib/supabase/campaigns";
import { messageStats, sequenceStats, sumStats } from "@/lib/supabase/message_sends";
import { listSegments } from "@/lib/supabase/segments";
import { putBack, settle } from "@/lib/settle";
import { EventSelect } from "./audience_fields";
import { SendingOff } from "./campaigns_kit";
import { CHANNEL_OPTIONS } from "./constants";
import { EmailComposer, EmailPreview } from "./message_composer";
import { SequencePeople } from "./sequence_people";
import { TextComposer } from "./text_composer";
import { useMessagingSetup } from "./use_messaging_setup";

const STATUS = { on: { label: "On", variant: "success", dotClass: "bg-emerald-400" }, off: { label: "Off", variant: "neutral", dotClass: "bg-zinc-400" } };
const n = (v) => Number(v || 0).toLocaleString("en-US");
const plural = (count, word) => `${n(count)} ${word}${count === 1 ? "" : "s"}`;
const triggerLabel = (config) => SEQUENCE_TRIGGERS.find((t) => t.value === (config?.trigger || "registration"))?.label || "";

function describeDelay(step, dateBased, first) {
  const parts = [step.delayDays ? plural(Number(step.delayDays), "day") : "", step.delayHours ? plural(Number(step.delayHours), "hour") : ""].filter(Boolean).join(" ");
  if (dateBased) return parts ? `${parts} ${step.when === "after" ? "after" : "before"} the start` : "When the event starts";
  return parts ? `${parts} ${first ? "after they join" : "after the step before"}` : first ? "Right away" : "Together with the step before";
}

function StepCard({ step, index, count, open, onToggle, onChange, onMove, onRemove, dateBased, setup, templates }) {
  const isEmail = (step.channel || "email") === "email";
  const [preview, setPreview] = useState(false);
  const title = isEmail ? step.subject || "No subject yet" : step.pushTitle || step.body || "Nothing written yet";
  const loadTemplate = (id) => {
    const c = templates.find((t) => t.id === id)?.config;
    if (c) onChange({ subject: c.subject || step.subject, previewText: c.previewText || "", blocks: toBlocks(c).map((b) => ({ ...b, id: crypto.randomUUID() })), body: c.body || "", greeting: Boolean(c.greeting) });
  };
  return (
    <section className="rounded-xl border border-border bg-surface-subtle" aria-label={`Step ${index + 1}`}>
      <div className="flex items-center gap-2 p-4">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-surface-card text-xs font-medium tabular-nums text-foreground">{index + 1}</span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-foreground">{title}</span>
            <span className="block text-xs text-text-secondary">{CHANNEL_OPTIONS.find((c) => c.value === (step.channel || "email"))?.label} · {describeDelay(step, dateBased, index === 0)}</span>
          </span>
          <ChevronDown className={`ml-auto h-4 w-4 shrink-0 text-text-tertiary transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {!dateBased ? (
          <>
            <Button size="icon-sm" variant="ghost" aria-label="Move up" disabled={!index} onClick={() => onMove(-1)}><ArrowUp className="h-4 w-4" /></Button>
            <Button size="icon-sm" variant="ghost" aria-label="Move down" disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDown className="h-4 w-4" /></Button>
          </>
        ) : null}
        <Button size="icon-sm" variant="ghost" aria-label={`Remove step ${index + 1}`} onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>
      </div>
      {open ? (
        <div className="space-y-5 border-t border-border p-4">
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Send as">
              <Select value={step.channel || "email"} onValueChange={(channel) => onChange({ channel })}>
                <SelectTrigger className="bg-surface-card"><SelectValue /></SelectTrigger>
                <SelectContent>{CHANNEL_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Days"><Input type="number" min={0} max={730} value={step.delayDays ?? 0} onChange={(e) => onChange({ delayDays: Math.max(0, Math.round(Number(e.target.value) || 0)) })} className="bg-surface-card tabular-nums" /></Field>
            <Field label="Hours"><Input type="number" min={0} max={23} value={step.delayHours ?? 0} onChange={(e) => onChange({ delayHours: Math.min(23, Math.max(0, Math.round(Number(e.target.value) || 0))) })} className="bg-surface-card tabular-nums" /></Field>
            {dateBased ? (
              <Field label="Counted">
                <Select value={step.when || "before"} onValueChange={(when) => onChange({ when })}>
                  <SelectTrigger className="bg-surface-card"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="before">Before the start</SelectItem><SelectItem value="after">After the start</SelectItem></SelectContent>
                </Select>
              </Field>
            ) : null}
          </div>
          {isEmail ? (
            <>
              <EmailComposer
                content={step}
                onChange={onChange}
                contactTags={setup.tags}
                action={templates.length ? (
                  <Select value="" onValueChange={loadTemplate}>
                    <SelectTrigger aria-label="Use a template" className="h-9 w-44 bg-surface-card"><SelectValue placeholder="Use a template" /></SelectTrigger>
                    <SelectContent>{templates.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
                  </Select>
                ) : null}
              />
              <Button size="sm" variant="outline" onClick={() => setPreview(!preview)}>{preview ? "Hide Preview" : "Show Preview"}</Button>
              {preview ? <EmailPreview content={step} sender={setup.sender || {}} event={setup.events[0] || null} /> : null}
            </>
          ) : <TextComposer channel={step.channel} projectId={setup.projectId} content={step} onChange={onChange} />}
        </div>
      ) : null}
    </section>
  );
}

function StepResults({ steps, stats }) {
  const bySteps = sumStats(stats, (r) => r.step);
  return (
    <DataTable
      data={steps}
      getRowKey={(s) => s.id}
      columns={[
        { key: "step", header: "Step", render: (s) => <span className="font-medium text-foreground">{steps.indexOf(s) + 1}. {s.subject || s.pushTitle || s.body || "Untitled"}</span> },
        ...[["sent", "Sent"], ["opened", "Opened"], ["clicked", "Clicked"], ["skipped", "Left out"], ["failed", "Failed"]].map(([key, header]) => ({ key, header, align: "right", className: "text-right tabular-nums text-text-secondary", render: (s) => (["opened", "clicked"].includes(key) && (s.channel || "email") !== "email" ? "" : n(bySteps.get(s.id)?.[key])) })),
      ]}
    />
  );
}

function SequenceEditor({ sequence, setup, segments, templates, stats, onBack, onSave }) {
  const [name, setName] = useState(sequence.name);
  const [config, setConfig] = useState(() => ({ ...sequence.config, steps: (sequence.config.steps || []).map((s, i) => ({ ...s, id: s.id || `s${i + 1}` })) }));
  const editKey = JSON.stringify([name, config]);
  const [savedKey, setSavedKey] = useState(editKey);
  const [openStep, setOpenStep] = useState(config.steps[0]?.id || "");
  const [busy, setBusy] = useState("");
  const { leave, dialog } = useUnsavedGuard(editKey !== savedKey);
  const { confirm, dialog: confirmDialog } = useConfirm();
  const set = (patch) => setConfig((c) => ({ ...c, ...patch }));
  const steps = config.steps;
  const setSteps = (next) => set({ steps: next });
  const dateBased = config.trigger === "date";
  const problems = sequenceProblems(config, setup);

  const save = async (active = sequence.active, success = "Saved.") => {
    setBusy(active === sequence.active ? "save" : "switch");
    const ok = await onSave(sequence.id, { name: name.trim() || "Untitled sequence", config, active }, success);
    setBusy("");
    if (ok) setSavedKey(editKey);
  };
  const toggle = async () => {
    if (sequence.active) return save(false, "Switched off. People already in it wait where they are.");
    if (problems.length) return toast.error(problems[0]);
    const who = config.trigger === "manual" ? "Nobody gets anything until you add people." : dateBased ? "Everyone who is going joins within ten minutes, and so does anyone who signs up later." : "Everyone who signs up from now on joins. People who signed up earlier don't.";
    return (await confirm({ title: "Switch this sequence on?", description: who, action: "Switch On" })) ? save(true, "Switched on.") : undefined;
  };
  const move = (i, by) => {
    const next = [...steps];
    const [s] = next.splice(i, 1);
    next.splice(i + by, 0, s);
    setSteps(next);
  };
  const add = () => {
    const step = { id: crypto.randomUUID(), channel: "email", delayDays: 1, delayHours: 0, subject: "", body: "", blocks: [], greeting: true };
    setSteps([...steps, step]);
    setOpenStep(step.id);
  };

  return (
    <EditorShell
      back={{ label: "Back", onClick: () => leave(onBack) }}
      title={<InlineTitleInput value={name} onChange={(e) => setName(e.target.value)} aria-label="Sequence name" placeholder="Untitled sequence" className="text-2xl font-semibold tracking-tight text-foreground md:text-3xl" />}
      badges={<StatusPill status={sequence.active ? "on" : "off"} map={STATUS} />}
      actions={
        <>
          <Button variant="outline" disabled={Boolean(busy) || (!SENDING_ON && !sequence.active)} onClick={toggle}>{busy === "switch" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {sequence.active ? "Switch Off" : "Switch On"}</Button>
          <Button disabled={Boolean(busy) || editKey === savedKey} onClick={() => save()}>{busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save</Button>
        </>
      }
      nav={[
        { key: "start", label: "Start", icon: Zap, desc: "What puts someone into this sequence." },
        { key: "steps", label: "Steps", icon: ListOrdered, desc: "The messages, in the order they go out." },
        { key: "people", label: "People", icon: Users, desc: "Who is in it, and what they get next." },
        { key: "results", label: "Results", icon: BarChart3, desc: "What happened to each step's messages." },
      ]}
      defaultSection="start"
      after={<>{dialog}{confirmDialog}</>}
    >
      {({ active }) => (
        <div className="space-y-6">
          <SendingOff />
          {problems.length && ["start", "steps"].includes(active) ? (
            <div className="rounded-xl border border-border bg-surface-subtle px-4 py-3 text-sm text-text-secondary">
              <p className="font-medium text-foreground">{sequence.active ? "On hold until this is fixed" : "Before you can switch this on"}</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
            </div>
          ) : null}
          {active === "start" ? (
            <SectionCard>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Starts with">
                  <Select value={config.trigger || "registration"} onValueChange={(trigger) => set({ trigger })}>
                    <SelectTrigger className="bg-surface-card"><SelectValue /></SelectTrigger>
                    <SelectContent>{SEQUENCE_TRIGGERS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field label="Event" hint={config.trigger === "manual" ? "Fills in the event tags." : dateBased ? "If it moves, the messages move with it." : "Leave it on every event, or pick one."}>
                  <EventSelect value={config.eventId} events={setup.events} onChange={(eventId) => set({ eventId: eventId || "" })} none={dateBased ? "Choose an event" : config.trigger === "manual" ? "No event" : "Every event"} />
                </Field>
              </div>
              <p className="mt-4 text-sm text-text-secondary">Someone joins once per event. They leave by themselves if they cancel or the event is cancelled. People who unsubscribed are skipped.</p>
            </SectionCard>
          ) : null}
          {active === "steps" ? (
            <div className="space-y-3">
              {steps.map((step, i) => (
                <StepCard key={step.id} step={step} index={i} count={steps.length} open={openStep === step.id} onToggle={() => setOpenStep(openStep === step.id ? "" : step.id)} dateBased={dateBased} setup={setup} templates={templates}
                  onChange={(patch) => setConfig((c) => ({ ...c, steps: c.steps.map((s) => (s.id === step.id ? { ...s, ...patch } : s)) }))} onMove={(by) => move(i, by)} onRemove={() => setSteps(steps.filter((s) => s.id !== step.id))} />
              ))}
              <Button variant="outline" onClick={add}><Plus className="h-4 w-4" /> Add Step</Button>
            </div>
          ) : null}
          {active === "people" ? <SequencePeople sequence={sequence} steps={steps.length} dateBased={dateBased} running={sequence.active} setup={setup} segments={segments} /> : null}
          {active === "results" ? <StepResults steps={steps} stats={stats.filter((r) => r.sourceId === sequence.id)} /> : null}
        </div>
      )}
    </EditorShell>
  );
}

export function DripSequencesScreen() {
  const setup = useMessagingSetup();
  const { projectId } = setup;
  const [state, setState] = useState({ sequences: [], templates: [], segments: [], stats: [], people: {} });
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [openId, setOpenId] = useState("");
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    let alive = true;
    Promise.all([listAssets(projectId, "sequence"), listAssets(projectId, "template"), listSegments(projectId), messageStats(projectId, "sequence"), sequenceStats(projectId)]).then(([sequences, templates, segments, stats, people]) => {
      if (!alive) return;
      setState({ sequences: sequences || [], templates: (templates || []).filter((t) => t.active), segments: segments || [], stats: stats || [], people: people || {} });
      setLoadFailed(Boolean(projectId) && (!sequences || !stats || !people));
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, openId, setLoadFailed]);

  const setSequences = (fn) => setState((s) => ({ ...s, sequences: fn(s.sequences) }));
  const replace = (saved) => setSequences((list) => list.map((s) => (s.id === saved.id ? saved : s)));
  const sent = useMemo(() => sumStats(state.stats), [state.stats]);

  const create = async (from = null) => {
    const record = { id: crypto.randomUUID(), projectId, module: "sequence", kind: "sequence", name: from ? `${from.name} (copy)` : "New sequence", active: false, config: from ? from.config : defaultSequenceConfig() };
    await settle(createAsset(record), {
      error: "Couldn't create the sequence. Try again.",
      onSaved: (saved) => {
        setSequences((list) => [saved, ...list]);
        setOpenId(saved.id);
      },
    });
  };
  const save = (id, patch, success) => settle(updateAsset(id, patch), { success, error: "Couldn't save the sequence. Your edits are still here, so try again.", onSaved: replace });
  const remove = async (s) => {
    if (!(await confirm({ title: `Delete "${s.name}"?`, description: "People still in it get nothing more.", action: "Delete", destructive: true }))) return;
    const index = state.sequences.findIndex((x) => x.id === s.id);
    setSequences((list) => list.filter((x) => x.id !== s.id));
    settle(softDeleteAsset(s.id), { success: `Deleted "${s.name}".`, error: `Couldn't delete "${s.name}". Try again.`, undo: () => setSequences((list) => putBack(list, s, index)) });
  };

  const open = state.sequences.find((s) => s.id === openId);
  if (open) return <SequenceEditor key={open.id} sequence={open} setup={setup} segments={state.segments} templates={state.templates} stats={state.stats} onBack={() => setOpenId("")} onSave={save} />;

  return (
    <MainScreenWrapper>
      <ScreenHeader title="Drip Sequences" description="A series of messages that goes out by itself, each a set time after the last or around an event's date." actions={<Button onClick={() => create()}><Plus className="h-4 w-4" /> New Sequence</Button>} />
      <SendingOff />
      {loadFailed ? <LoadError what="your sequences" onRetry={retryLoad} /> : loading ? (
        <div className="flex justify-center rounded-xl border border-border bg-surface-subtle py-16"><LogoLoading size={40} label="Loading sequences" /></div>
      ) : (
        <DataTable
          data={state.sequences}
          getRowKey={(s) => s.id}
          onRowClick={(s) => setOpenId(s.id)}
          columns={[
            { key: "name", header: "Sequence", render: (s) => <div><p className="font-medium text-foreground">{s.name}</p><p className="text-xs text-text-secondary">{plural((s.config.steps || []).length, "step")} · {triggerLabel(s.config)}</p></div> },
            { key: "status", header: "Status", render: (s) => <StatusPill status={s.active ? "on" : "off"} map={STATUS} /> },
            { key: "people", header: "In progress", align: "right", className: "text-right tabular-nums text-text-secondary", render: (s) => n(state.people[s.id]?.active) },
            { key: "done", header: "Finished", align: "right", className: "text-right tabular-nums text-text-secondary", render: (s) => n(state.people[s.id]?.done) },
            { key: "sent", header: "Messages sent", align: "right", className: "text-right tabular-nums text-text-secondary", render: (s) => n(sent.get(s.id)?.sent) },
            { key: "actions", header: "", align: "right", render: (s) => <ActionMenu label={`Actions for ${s.name}`} items={[{ icon: Pencil, label: "Edit", onSelect: () => setOpenId(s.id) }, { icon: Copy, label: "Duplicate", onSelect: () => create(s) }, { separator: true }, { icon: Trash2, label: "Delete", destructive: true, onSelect: () => remove(s) }]} /> },
          ]}
          empty={<div className="rounded-xl border border-border bg-surface-subtle"><EmptyState icon={Workflow} title="No sequences yet" description="Welcome new guests, count down to the day, or follow up afterwards." /></div>}
        />
      )}
      {dialog}
    </MainScreenWrapper>
  );
}

export default DripSequencesScreen;
