"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Check, Loader2 } from "lucide-react";

import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from "@geiger/ui";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { PAPER_FORMATS } from "@/lib/conference/input";
import { callJson } from "@/lib/messaging/post_json";
import { FileList, LabeledField, Section, outline } from "./parts";

const EMPTY = { title: "", abstract: "", authorName: "", email: "", company: "", bio: "", track: "", format: "Talk", links: "", fax: "" };
const day = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function Fields({ draft, setDraft, tracks, own = false, disabled, problem }) {
  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: typeof e === "string" ? e : e.target.value }));
  const bad = (key) => (problem?.field === key ? { "aria-invalid": true, "aria-describedby": "cfp-problem" } : {});
  return (
    <fieldset disabled={disabled} className="space-y-6">
      <Section title="Your talk">
        <LabeledField label="Title" htmlFor="cfp-title"><Input id="cfp-title" value={draft.title} onChange={set("title")} maxLength={200} className="h-11" {...bad("title")} /></LabeledField>
        <LabeledField label="What it's about" hint="The reviewers read this. Tell them who it's for and what people will take away." htmlFor="cfp-abstract"><Textarea id="cfp-abstract" rows={8} value={draft.abstract} onChange={set("abstract")} maxLength={6000} {...bad("abstract")} /></LabeledField>
        <div className="grid gap-4 sm:grid-cols-2">
          <LabeledField label="Format"><Select value={draft.format} onValueChange={set("format")} disabled={disabled}><SelectTrigger aria-label="Format" className="h-11"><SelectValue /></SelectTrigger><SelectContent>{PAPER_FORMATS.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}</SelectContent></Select></LabeledField>
          {tracks.length ? <LabeledField label="Track"><Select value={draft.track} onValueChange={set("track")} disabled={disabled}><SelectTrigger aria-label="Track" className="h-11" {...bad("track")}><SelectValue placeholder="Choose one" /></SelectTrigger><SelectContent>{tracks.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent></Select></LabeledField> : null}
        </div>
        <LabeledField label="Links" hint="Slides, a video of an earlier talk, anything useful. One per line." htmlFor="cfp-links"><Textarea id="cfp-links" rows={2} value={draft.links} onChange={set("links")} /></LabeledField>
      </Section>
      <Section title="About you">
        <div className="grid gap-4 sm:grid-cols-2">
          <LabeledField label="Name" htmlFor="cfp-name"><Input id="cfp-name" autoComplete="name" value={draft.authorName} onChange={set("authorName")} className="h-11" {...bad("authorName")} /></LabeledField>
          {own ? null : <LabeledField label="Email" hint="We send you a link to follow your proposal." htmlFor="cfp-email"><Input id="cfp-email" type="email" autoComplete="email" value={draft.email} onChange={set("email")} className="h-11" {...bad("email")} /></LabeledField>}
          <LabeledField label="Company" htmlFor="cfp-company"><Input id="cfp-company" autoComplete="organization" value={draft.company} onChange={set("company")} className="h-11" /></LabeledField>
        </div>
        <LabeledField label="Bio" htmlFor="cfp-bio"><Textarea id="cfp-bio" rows={4} value={draft.bio} onChange={set("bio")} maxLength={3000} /></LabeledField>
      </Section>
    </fieldset>
  );
}

const toBody = (draft) => ({ ...draft, links: draft.links.split("\n").map((l) => l.trim()).filter(Boolean) });

// The public form for sending in a talk.
export function PaperForm({ eventId, call, disabled }) {
  const [draft, setDraft] = useState(EMPTY);
  const [state, setState] = useState({ busy: false, done: null, problem: null });
  const send = async (e) => {
    e.preventDefault();
    setState({ busy: true, done: null, problem: null });
    const res = await callJson(`/e/${eventId}/papers/submit`, { body: toBody(draft) });
    if (res.error) {
      setState({ busy: false, done: null, problem: res });
      return toast.error(res.error);
    }
    setState({ busy: false, done: res, problem: null });
    window.scrollTo({ top: 0 });
  };
  if (state.done) {
    return (
      <Section title="Your talk is in" hint={state.done.sent ? `We sent a link to ${draft.email}. Use it to change your proposal or see the decision.` : "The organizer has it. We couldn't email you a link just now, so write to the organizer if you need to change something."}>
        <Button variant="outline" className={outline} onClick={() => { setState({ busy: false, done: null, problem: null }); setDraft((d) => ({ ...EMPTY, authorName: d.authorName, email: d.email, company: d.company, bio: d.bio })); }}><Check className="h-4 w-4" /> Send another talk</Button>
      </Section>
    );
  }
  return (
    <form onSubmit={send} className="space-y-6" noValidate>
      {call.intro || call.closesOn ? <div className="space-y-2 text-sm text-text-secondary">{call.intro ? <p className="whitespace-pre-line leading-relaxed">{call.intro}</p> : null}{call.closesOn ? <p className="font-medium text-foreground">Open until {day(call.closesOn)}</p> : null}</div> : null}
      <Fields draft={draft} setDraft={setDraft} tracks={call.tracks} disabled={disabled} problem={state.problem} />
      <input type="text" name="fax" value={draft.fax} onChange={(e) => setDraft((d) => ({ ...d, fax: e.target.value }))} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-px w-px opacity-0" />
      {state.problem ? <p id="cfp-problem" role="alert" className="text-sm text-red-700 dark:text-red-300">{state.problem.error}</p> : null}
      <Button type="submit" className="h-11 w-full sm:w-auto" disabled={disabled || state.busy}>{state.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Send your talk</Button>
    </form>
  );
}

const STATUS = {
  "In review": "The organizer is still reading proposals. You'll get an email when there's a decision.",
  Accepted: "Your talk is accepted. The organizer will send you a speaker page for the rest.",
  Waitlisted: "Your talk is on the waiting list. You'll get an email if a place opens up.",
  Rejected: "Your talk wasn't selected this time. Thank you for sending it.",
  Withdrawn: "You withdrew this proposal.",
};
const fromView = (v) => ({ title: v.title, abstract: v.abstract, authorName: v.authorName, company: v.company, bio: v.bio, track: v.track, format: v.format, links: v.links.join("\n") });

// An author's own proposal: where it stands, and changes while the call is open.
export function AuthorPage({ token, initial }) {
  const base = `/e/paper/${encodeURIComponent(token)}`;
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState(() => fromView(initial));
  const [busy, setBusy] = useState("");
  const { confirm, dialog } = useConfirm();
  const dirty = JSON.stringify(draft) !== JSON.stringify(fromView(view));
  const send = async (body, key, message) => {
    setBusy(key);
    const res = await callJson(`${base}/save`, { body });
    setBusy("");
    if (res.error) return toast.error(res.error);
    setView(res.view);
    setDraft(fromView(res.view));
    toast.success(message);
  };
  const withdraw = async () => {
    if (await confirm({ title: "Withdraw this proposal?", description: "The organizer stops considering it. You can't undo this here.", action: "Withdraw", destructive: true })) send({ withdraw: true }, "withdraw", "Withdrawn.");
  };
  return (
    <div className="space-y-6">
      <Section title={view.status} hint={STATUS[view.status]}>
        {view.message ? <p className="whitespace-pre-line text-sm text-foreground">{view.message}</p> : null}
        {view.status !== "Withdrawn" && view.status !== "Rejected" ? <Button variant="outline" className={outline} disabled={Boolean(busy)} onClick={withdraw}>{busy === "withdraw" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Withdraw</Button> : null}
      </Section>
      <form onSubmit={(e) => { e.preventDefault(); send({ fields: toBody(draft) }, "form", "Saved."); }} className="space-y-6">
        <Fields draft={draft} setDraft={setDraft} tracks={view.tracks} own disabled={!view.canEdit} />
        {view.canEdit ? <Button type="submit" className="h-11 w-full sm:w-auto" disabled={!dirty || Boolean(busy)}>{busy === "form" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {dirty ? "Save" : "Saved"}</Button> : null}
      </form>
      <Section title="Files" hint="Anything that helps the reviewers, up to 50 MB each."><FileList files={view.files} path={`${base}/file`} purpose="document" onChange={(files) => setView((v) => ({ ...v, files }))} /></Section>
      {dialog}
    </div>
  );
}
