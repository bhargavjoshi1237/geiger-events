"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Check, ExternalLink, Loader2 } from "lucide-react";

import { Button, Input, Textarea } from "@geiger/ui";
import { callJson } from "@/lib/messaging/post_json";
import { FileList, LabeledField, LinkRows, PhotoField, Section } from "./parts";
import { PartnerLeads } from "./partner_leads";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
const TEXT = ["description", "website", "contactName", "contactPhone", "ctaLabel", "ctaUrl", "videoUrl"];
const draftOf = (v) => ({ ...Object.fromEntries(TEXT.map((k) => [k, v[k]])), resources: v.resources, reps: v.reps.join("\n") });

// A sponsor's or exhibitor's own page: what guests see about them, what they get, and who visited.
export function PartnerPage({ token, initial, events }) {
  const base = `/e/partner/${encodeURIComponent(token)}`;
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState(() => draftOf(initial));
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const was = draftOf(view);
  const changed = Object.keys(draft).filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(was[k]));

  const save = async (e) => {
    e.preventDefault();
    const fields = Object.fromEntries(changed.map((k) => [k, k === "reps" ? draft.reps.split("\n") : draft[k]]));
    setBusy(true);
    const res = await callJson(`${base}/save`, { body: { fields } });
    setBusy(false);
    if (res.error) return toast.error(res.error);
    setView((v) => ({ ...res.view, leads: v.leads }));
    setDraft(draftOf(res.view));
    toast.success("Saved.");
  };

  return (
    <div className="space-y-6">
      {view.note ? <p className="whitespace-pre-line rounded-xl border border-border bg-surface-subtle p-4 text-sm text-text-secondary">{view.note}</p> : null}
      {events.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {events.map((e) => (
            <li key={e.id} className="space-y-1 rounded-xl border border-border bg-surface-subtle p-4">
              <p className="text-sm font-semibold text-foreground">{e.name}</p>
              <p className="text-sm text-text-secondary">{[e.when, e.where].filter(Boolean).join(" · ")}</p>
              {e.booths.length ? <p className="text-sm text-foreground">{e.booths.length === 1 ? "Booth" : "Booths"} {e.booths.join(", ")}</p> : null}
              {e.expo ? <a href={`${BASE}/e/${e.id}/expo`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-foreground underline underline-offset-4"><ExternalLink className="h-4 w-4" /> See your place on the event&apos;s page</a> : null}
            </li>
          ))}
        </ul>
      ) : null}

      <PartnerLeads path={`${base}/leads`} events={events} leads={view.leads} visits={view.visits} onLeads={(leads) => setView((v) => ({ ...v, leads }))} />

      <Section title="Logo"><PhotoField square photo={view.logo} label="Choose a logo" path={`${base}/save`} onSaved={(res) => setView((v) => ({ ...v, logo: res.view.logo }))} /></Section>
      <form onSubmit={save} className="space-y-6">
        <Section title="What guests see" hint="Shown on the event's sponsors and expo page once the organizer publishes it.">
          <LabeledField label="About you" htmlFor="pt-desc"><Textarea id="pt-desc" rows={5} value={draft.description} onChange={set("description")} maxLength={2000} placeholder="What you do and what visitors will find at your stand" /></LabeledField>
          <div className="grid gap-4 sm:grid-cols-2">
            <LabeledField label="Website" htmlFor="pt-web"><Input id="pt-web" value={draft.website} onChange={set("website")} className="h-11" placeholder="example.com" /></LabeledField>
            <LabeledField label="Video" htmlFor="pt-video" hint="YouTube, Vimeo or a link to a video file."><Input id="pt-video" value={draft.videoUrl} onChange={set("videoUrl")} className="h-11" placeholder="youtu.be/…" /></LabeledField>
            <LabeledField label="Button text" htmlFor="pt-cta"><Input id="pt-cta" value={draft.ctaLabel} onChange={set("ctaLabel")} maxLength={40} className="h-11" placeholder="Book a demo" /></LabeledField>
            <LabeledField label="Button link" htmlFor="pt-ctaurl"><Input id="pt-ctaurl" value={draft.ctaUrl} onChange={set("ctaUrl")} className="h-11" placeholder="example.com/demo" /></LabeledField>
          </div>
          <div className="space-y-1.5"><p className="text-sm font-medium text-foreground">Links to share</p><LinkRows value={draft.resources} onChange={(resources) => setDraft((d) => ({ ...d, resources }))} /></div>
          <LabeledField label="People at your stand" hint="One name per line." htmlFor="pt-reps"><Textarea id="pt-reps" rows={3} value={draft.reps} onChange={set("reps")} /></LabeledField>
        </Section>
        <Section title="Who the organizer talks to" hint="Not shown to guests.">
          <div className="grid gap-4 sm:grid-cols-2">
            <LabeledField label="Name" htmlFor="pt-name"><Input id="pt-name" value={draft.contactName} onChange={set("contactName")} className="h-11" /></LabeledField>
            <LabeledField label="Phone" htmlFor="pt-phone"><Input id="pt-phone" type="tel" value={draft.contactPhone} onChange={set("contactPhone")} className="h-11" /></LabeledField>
          </div>
        </Section>
        <div className="sticky bottom-4 flex justify-end"><Button type="submit" className="h-11 w-full shadow-lg sm:w-auto" disabled={!changed.length || busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {changed.length ? "Save" : "Saved"}</Button></div>
      </form>
      {view.benefits.length ? (
        <Section title={view.packageName ? `What's included in ${view.packageName}` : "What's included"}>
          <ul className="grid gap-2 sm:grid-cols-2">{view.benefits.map((b) => <li key={b} className="flex items-start gap-2 text-sm text-foreground"><Check className="mt-0.5 h-4 w-4 shrink-0 text-text-tertiary" /> {b}</li>)}</ul>
        </Section>
      ) : null}
      <Section title="Files" hint="Artwork and documents between you and the organizer, up to 50 MB each. Guests don't see them.">
        <FileList files={view.files} path={`${base}/file`} purpose="document" onChange={(files) => setView((v) => ({ ...v, files }))} />
      </Section>
    </div>
  );
}
