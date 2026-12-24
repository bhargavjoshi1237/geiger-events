"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Check, Circle, ExternalLink, Loader2, X } from "lucide-react";

import { Button, Checkbox, Input, Textarea, cn } from "@geiger/ui";
import { callJson } from "@/lib/messaging/post_json";
import { FileList, LabeledField, PhotoField, Section, outline } from "./parts";

const TEXT = ["title", "company", "phone", "bio", "twitter", "linkedin", "website", "avNeeds", "availability"];
const draftOf = (view) => ({ ...Object.fromEntries(TEXT.map((k) => [k, view[k]])), avNone: view.avNone, anyTime: view.anyTime });

function Tick({ id, label, checked, onChange }) {
  return (
    <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-foreground">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} /> {label}
    </label>
  );
}

// A speaker's own page: answer the invitation, send the details the organizer needs, and see when and where to be.
export function SpeakerPage({ token, initial, events }) {
  const base = `/e/speaker/${encodeURIComponent(token)}`;
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState(() => draftOf(initial));
  const [busy, setBusy] = useState("");
  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: typeof e === "boolean" ? e : e.target.value }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(view));

  const send = async (body, key, message) => {
    setBusy(key);
    const res = await callJson(`${base}/save`, { body });
    setBusy("");
    if (res.error) return toast.error(res.error);
    setView(res.view);
    if (body.fields) setDraft(draftOf(res.view));
    toast.success(message);
  };
  const saveForm = (e) => {
    e.preventDefault();
    const was = draftOf(view);
    send({ fields: Object.fromEntries(Object.entries(draft).filter(([k, v]) => v !== was[k])) }, "form", "Saved. The organizer can see it now.");
  };

  const left = view.tasks.filter((t) => !t.done);
  return (
    <div className="space-y-6">
      <Section
        title={view.status === "Confirmed" ? "You're speaking" : view.status === "Declined" ? "You said you can't make it" : "Can you speak?"}
        hint={view.note || (view.status === "Confirmed" ? (left.length ? "Thank you. A few details are still needed below." : "Thank you. We have everything we need.") : "Your answer goes straight to the organizer. You can change it here later.")}
      >
        <div className="flex flex-wrap gap-2">
          <Button className="h-11" variant={view.status === "Confirmed" ? "default" : "outline"} aria-pressed={view.status === "Confirmed"} disabled={Boolean(busy)} onClick={() => send({ reply: "yes" }, "yes", "Thank you. The organizer knows.")}>{busy === "yes" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Yes, I&apos;ll speak</Button>
          <Button className={cn("h-11", view.status === "Declined" ? "" : outline)} variant={view.status === "Declined" ? "default" : "outline"} aria-pressed={view.status === "Declined"} disabled={Boolean(busy)} onClick={() => send({ reply: "no" }, "no", "The organizer knows you can't make it.")}>{busy === "no" ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />} No, I can&apos;t</Button>
        </div>
        {view.status !== "Declined" ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border pt-4 text-sm" aria-label="What the organizer needs">
            {view.tasks.map((t) => <li key={t.key} className={cn("inline-flex items-center gap-1.5", t.done ? "text-text-tertiary" : "text-foreground")}>{t.done ? <Check className="h-4 w-4" /> : <Circle className="h-4 w-4 text-text-tertiary" />}{t.label}<span className="sr-only">{t.done ? "done" : "still needed"}</span></li>)}
            {view.deadline && left.length ? <li className="text-text-secondary">Needed by {view.deadline}</li> : null}
          </ul>
        ) : null}
      </Section>

      {events.map((event) => (
        <Section key={event.id} title={event.name} hint={[event.when, event.where].filter(Boolean).join(" · ")}>
          {event.sessions.length ? (
            <ul className="space-y-2">
              {event.sessions.map((s) => (
                <li key={s.id} className="rounded-lg border border-border bg-surface-card p-4">
                  <p className="text-sm font-semibold text-foreground">{s.title}</p>
                  <p className="mt-1 text-sm text-text-secondary">{[s.day, [s.start, s.end].filter(Boolean).join(" – "), s.room, s.track].filter(Boolean).join(" · ") || "Time and room to come"}</p>
                  {s.draft ? <p className="mt-1 text-xs text-text-tertiary">Not final yet</p> : null}
                  {s.description ? <p className="mt-2 whitespace-pre-line text-sm text-text-secondary">{s.description}</p> : null}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-text-secondary">Your session isn&apos;t on the agenda yet. It shows up here when it is.</p>}
          {event.backstage.map((b) => (
            <div key={b.id} className="space-y-2 rounded-lg border border-border bg-surface-card p-4 text-sm">
              <p className="font-semibold text-foreground">Backstage: {b.name}</p>
              <p className="text-text-secondary">{[b.session, b.callTime && `Be there at ${b.callTime}`, b.contact && `Ask for ${b.contact}`].filter(Boolean).join(" · ")}</p>
              {b.runOfShow ? <p className="whitespace-pre-line text-text-secondary">{b.runOfShow}</p> : null}
              {b.joinUrl ? <Button asChild variant="outline" size="sm" className={outline}><a href={b.joinUrl} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Join backstage</a></Button> : null}
            </div>
          ))}
        </Section>
      ))}

      {view.status !== "Declined" ? (
        <>
          <Section title="Photo" hint="Shown next to your name on the agenda.">
            <PhotoField photo={view.photo} path={`${base}/save`} onSaved={(res) => setView(res.view)} />
          </Section>
          <form onSubmit={saveForm} className="space-y-6">
            <Section title="About you" hint="Your name, title, company, bio and links are shown to guests. Your phone number isn't.">
              <div className="grid gap-4 sm:grid-cols-2">
                <LabeledField label="Job title" htmlFor="sp-title"><Input id="sp-title" value={draft.title} onChange={set("title")} maxLength={200} className="h-11" /></LabeledField>
                <LabeledField label="Company" htmlFor="sp-company"><Input id="sp-company" value={draft.company} onChange={set("company")} maxLength={200} className="h-11" /></LabeledField>
              </div>
              <LabeledField label="Bio" htmlFor="sp-bio"><Textarea id="sp-bio" rows={6} value={draft.bio} onChange={set("bio")} maxLength={4000} placeholder="A few sentences about you and your work" /></LabeledField>
              <div className="grid gap-4 sm:grid-cols-2">
                <LabeledField label="Website" htmlFor="sp-web"><Input id="sp-web" value={draft.website} onChange={set("website")} className="h-11" placeholder="example.com" /></LabeledField>
                <LabeledField label="LinkedIn" htmlFor="sp-li"><Input id="sp-li" value={draft.linkedin} onChange={set("linkedin")} className="h-11" placeholder="linkedin.com/in/you" /></LabeledField>
                <LabeledField label="X" htmlFor="sp-x"><Input id="sp-x" value={draft.twitter} onChange={set("twitter")} className="h-11" placeholder="@you" /></LabeledField>
                <LabeledField label="Phone" htmlFor="sp-phone" hint="For the organizer, on the day."><Input id="sp-phone" type="tel" value={draft.phone} onChange={set("phone")} className="h-11" /></LabeledField>
              </div>
            </Section>
            <Section title="On stage" hint="Microphone, adapters, sound, a clicker: anything you need in the room.">
              <Tick id="sp-avnone" label="I don't need anything special" checked={draft.avNone} onChange={set("avNone")} />
              {!draft.avNone ? <Textarea aria-label="What you need on stage" rows={3} value={draft.avNeeds} onChange={set("avNeeds")} maxLength={2000} /> : null}
            </Section>
            <Section title="When you can make it" hint="Arrival, departure, and any time that doesn't work.">
              <Tick id="sp-any" label="Any time during the event" checked={draft.anyTime} onChange={set("anyTime")} />
              {!draft.anyTime ? <Textarea aria-label="When you can make it" rows={3} value={draft.availability} onChange={set("availability")} maxLength={2000} /> : null}
            </Section>
            <div className="sticky bottom-4 flex justify-end">
              <Button type="submit" className="h-11 w-full shadow-lg sm:w-auto" disabled={!dirty || Boolean(busy)}>{busy === "form" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {dirty ? "Save" : "Saved"}</Button>
            </div>
          </form>
          <Section title="Slides and files" hint="Up to 50 MB each. Only the organizer's team can open them.">
            <FileList files={view.files} path={`${base}/file`} onChange={(files) => setView((v) => ({ ...v, files, tasks: v.tasks.map((t) => (t.key === "slides" ? { ...t, done: files.some((f) => f.purpose === "slides") } : t)) }))} />
          </Section>
        </>
      ) : null}
    </div>
  );
}
