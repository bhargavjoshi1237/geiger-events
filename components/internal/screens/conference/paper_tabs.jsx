"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Globe, Loader2, Megaphone } from "lucide-react";

import { Button, Textarea } from "@geiger/ui";
import { Field, SettingRow, SettingsList } from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { EventDatePicker } from "@/components/internal/screens/events/date_time_fields";
import { DEFAULT_CALL, callOf } from "@/lib/conference/papers";
import { useEventConfig } from "@/lib/events/use-event-config";
import { callJson } from "@/lib/messaging/post_json";
import { EventPageDialog, PageLinks } from "./event_page_dialog";
import { scoreText } from "./paper_reviews";

const outline = "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground";
const CHOICES = [["Accepted", "Accept"], ["Waitlisted", "Waiting list"], ["Rejected", "Reject"]];
const ASK = {
  Accepted: "The talk goes on the agenda as a draft with its speaker, and the author gets an email.",
  Waitlisted: "The author gets an email saying they're on the waiting list.",
  Rejected: "The author gets an email saying it wasn't selected.",
};

// Decides a proposal. The author hears about it only from here, so changing the status by hand tells nobody.
export function DecisionPanel({ record, commit }) {
  const config = record.config || {};
  const [note, setNote] = useState(config.decisionNote || "");
  const [busy, setBusy] = useState("");
  const { confirm, dialog } = useConfirm();
  const decide = (decision, label) => async () => {
    if (!(await confirm({ title: `${label} “${record.name}”?`, description: config.email ? ASK[decision] : "There's no email address on this proposal, so nobody is emailed.", action: label }))) return;
    setBusy(decision);
    const res = await callJson("/api/conference/papers", { body: { id: record.id, decision, note } });
    setBusy("");
    if (res.error) return toast.error(res.error);
    commit(res.record);
    if (res.emailed) toast.success("Saved, and the author was emailed.");
    else toast.message("Saved.", { description: res.why });
  };
  if (record.status === "Withdrawn") return <p className="text-sm text-text-secondary">The author withdrew this proposal.</p>;
  return (
    <div className="space-y-4">
      {record._reviews?.asked ? <p className="text-sm text-foreground">{record._reviews.scored ? `The reviewers gave it ${scoreText(record._reviews)}${record._reviews.scored < record._reviews.asked ? `, with ${record._reviews.asked - record._reviews.scored} still to come` : ""}.` : "No reviewer has scored it yet."} The decision is yours.</p> : null}
      <p className="text-sm text-text-secondary">{config.decision ? `Decided: ${config.decision}${config.decidedAt ? `, ${new Date(config.decidedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}. You can change it; the author gets a new email.` : "The author hasn't been told anything yet."}</p>
      <Field label="Message to the author" hint="Optional. Added to the email and their page."><Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} /></Field>
      <div className="flex flex-wrap gap-2">
        {CHOICES.map(([decision, label]) => <Button key={decision} variant={decision === "Accepted" ? "default" : "outline"} className={decision === "Accepted" ? "" : outline} disabled={Boolean(busy) || !config.eventId} onClick={decide(decision, label)}>{busy === decision ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {label}</Button>)}
      </div>
      {!config.eventId ? <p className="text-xs text-text-tertiary">Choose the event this proposal is for first, under Event.</p> : null}
      {config.decision === "Accepted" && config.sessionId ? <p className="text-xs text-text-tertiary">It&apos;s in Agenda Builder as a draft session, and the author is under Speakers.</p> : null}
      {dialog}
    </div>
  );
}

function CallSettings({ event, onPatch }) {
  const [saved, , save, saving] = useEventConfig(event, "callForPapers", DEFAULT_CALL, onPatch);
  const call = callOf({ callForPapers: saved });
  const [draft, setDraft] = useState({ intro: call.intro, tracks: (call.tracks || []).join("\n") });
  const tracks = [...new Set(draft.tracks.split("\n").map((t) => t.trim().slice(0, 100)).filter(Boolean))];
  const keep = () => (draft.intro !== call.intro || tracks.join("\n") !== (call.tracks || []).join("\n")) && save({ ...call, intro: draft.intro, tracks });
  return (
    <div className="space-y-4">
      <SettingsList>
        <SettingRow icon={Globe} title="Take talk proposals" description="Adds a “Submit a talk” button to the event page. Each author gets a private link to follow their proposal." checked={call.open} disabled={saving} onCheckedChange={(open) => save({ ...call, open })} />
      </SettingsList>
      <Field label="Last day" hint="Optional. Closes at the end of this day in the event's time zone."><EventDatePicker value={call.closesOn} onChange={(closesOn) => save({ ...call, closesOn: closesOn || "" })} /></Field>
      <Field label="What you're looking for" hint="Optional. Shown above the form." htmlFor="cfp-intro"><Textarea id="cfp-intro" rows={4} value={draft.intro} onChange={(e) => setDraft((d) => ({ ...d, intro: e.target.value }))} onBlur={keep} maxLength={4000} /></Field>
      <Field label="Tracks" hint="Optional, one per line. Authors must choose one." htmlFor="cfp-tracks"><Textarea id="cfp-tracks" rows={3} value={draft.tracks} onChange={(e) => setDraft((d) => ({ ...d, tracks: e.target.value }))} onBlur={keep} /></Field>
      <PageLinks event={event} path="papers" live={call.open} />
    </div>
  );
}

export function CallForPapersButton() {
  return <EventPageDialog icon={Megaphone} label="Open the call" title="Call for papers" description="A public form where people send in talks for one event. What they send lands in this list." Settings={CallSettings} />;
}

export function LinksField({ record }) {
  const links = Array.isArray(record.config?.links) ? record.config.links : [];
  if (!links.length) return null;
  return <ul className="space-y-1">{links.map((l) => <li key={l}><a href={l} target="_blank" rel="noopener noreferrer" className="break-all text-sm text-foreground underline underline-offset-4">{l}</a></li>)}</ul>;
}
