"use client";

import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import { Building2, Check, Download, ExternalLink, Loader2, PlayCircle, Search } from "lucide-react";

import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, EmptyState, Input, Textarea, cn } from "@geiger/ui";
import { callJson } from "@/lib/messaging/post_json";
import { LabeledField, outline } from "./parts";

function Mark({ stand, className }) {
  return stand.logo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={stand.logo} alt="" className={cn("rounded-lg bg-white object-contain p-2 ring-1 ring-border", className)} />
  ) : <span className={cn("flex items-center justify-center rounded-lg bg-surface-card text-text-tertiary ring-1 ring-border", className)}><Building2 className="h-6 w-6" /></span>;
}

const place = (s) => (s.booths.length ? `${s.booths.length === 1 ? "Booth" : "Booths"} ${s.booths.join(", ")}` : "");

function ShareForm({ eventId, stand }) {
  const [draft, setDraft] = useState({ name: "", email: "", company: "", message: "", agreed: false });
  const [state, setState] = useState("");
  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const send = async (e) => {
    e.preventDefault();
    setState("busy");
    const res = await callJson(`/e/${eventId}/expo/share`, { body: { id: stand.id, ...draft } });
    setState(res.error ? "" : "sent");
    if (res.error) toast.error(res.error);
  };
  if (state === "sent") return <p className="flex items-center gap-2 rounded-lg border border-border bg-surface-subtle p-4 text-sm text-foreground"><Check className="h-4 w-4" /> {stand.name} has your details.</p>;
  return (
    <form onSubmit={send} className="space-y-3 rounded-lg border border-border bg-surface-subtle p-4">
      <p className="text-sm font-semibold text-foreground">Ask {stand.name} to contact you</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <LabeledField label="Name" htmlFor="sh-name"><Input id="sh-name" required autoComplete="name" value={draft.name} onChange={set("name")} className="h-11" /></LabeledField>
        <LabeledField label="Email" htmlFor="sh-email"><Input id="sh-email" required type="email" autoComplete="email" value={draft.email} onChange={set("email")} className="h-11" /></LabeledField>
      </div>
      <LabeledField label="Company" htmlFor="sh-company"><Input id="sh-company" autoComplete="organization" value={draft.company} onChange={set("company")} className="h-11" /></LabeledField>
      <LabeledField label="Message" htmlFor="sh-msg"><Textarea id="sh-msg" rows={2} value={draft.message} onChange={set("message")} maxLength={1000} /></LabeledField>
      <label htmlFor="sh-ok" className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-text-secondary"><Checkbox id="sh-ok" checked={draft.agreed} onCheckedChange={(v) => setDraft((d) => ({ ...d, agreed: v === true }))} /> Share these details with {stand.name} and the organizer</label>
      <Button type="submit" className="h-11 w-full sm:w-auto" disabled={!draft.agreed || state === "busy"}>{state === "busy" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Send</Button>
    </form>
  );
}

function Video({ video, name }) {
  if (video.type === "iframe") return <div className="aspect-video overflow-hidden rounded-lg border border-border bg-black"><iframe src={video.src} title={`Video from ${name}`} className="h-full w-full" allow="fullscreen; picture-in-picture" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" /></div>;
  if (video.type === "video") return <video src={video.src} controls preload="metadata" className="aspect-video w-full rounded-lg border border-border bg-black" />;
  return <Button asChild variant="outline" className={outline}><a href={video.src} target="_blank" rel="noopener noreferrer"><PlayCircle className="h-4 w-4" /> Watch Their Video</a></Button>;
}

// Everyone sponsoring or exhibiting at an event, with a page for each.
export function PublicExpo({ eventId, stands }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(null);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? stands.filter((s) => `${s.name} ${s.description} ${s.booths.join(" ")}`.toLowerCase().includes(q)) : stands;
  }, [stands, search]);
  const groups = [["Sponsors", shown.filter((s) => s.kind === "sponsor")], ["Exhibitors", shown.filter((s) => s.kind === "exhibitor")]].filter(([, list]) => list.length);
  const show = (stand) => {
    setOpen(stand);
    callJson(`/e/${eventId}/expo/visit`, { body: { id: stand.id } });
  };

  if (!stands.length) return <EmptyState icon={Building2} title="Nobody is listed yet" description="Sponsors and exhibitors show up here as they're confirmed." />;
  return (
    <div className="space-y-8">
      {stands.length > 8 ? (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
          <Input aria-label="Search sponsors and exhibitors" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or booth" className="h-11 pl-9" />
        </div>
      ) : null}
      {groups.map(([title, list]) => (
        <section key={title} className="space-y-3">
          <h2 className="text-lg font-semibold text-foreground">{title}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {list.map((s) => {
              const inner = (
                <>
                  <Mark stand={s} className="h-14 w-14 shrink-0" />
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block truncate text-sm font-semibold text-foreground">{s.name}</span>
                    <span className="block truncate text-xs text-text-secondary">{[s.tier, place(s)].filter(Boolean).join(" · ") || s.description}</span>
                  </span>
                </>
              );
              return (
                <li key={s.id}>
                  {s.plain ? <div className="flex items-center gap-4 rounded-xl border border-border bg-surface-subtle p-4">{inner}</div> : <button type="button" onClick={() => show(s)} className="flex w-full items-center gap-4 rounded-xl border border-border bg-surface-subtle p-4 text-left transition-colors hover:border-border-strong">{inner}</button>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {!groups.length ? <p className="text-sm text-text-secondary">Nobody matches “{search}”.</p> : null}

      <Dialog open={Boolean(open)} onOpenChange={(v) => !v && setOpen(null)}>
        <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
          {open ? (
            <>
              <DialogHeader className="flex-row items-center gap-4 space-y-0 text-left">
                <Mark stand={open} className="h-16 w-16 shrink-0" />
                <div className="min-w-0 space-y-1">
                  <DialogTitle>{open.name}</DialogTitle>
                  <DialogDescription>{[open.tier, place(open)].filter(Boolean).join(" · ") || (open.kind === "sponsor" ? "Sponsor" : "Exhibitor")}</DialogDescription>
                </div>
              </DialogHeader>
              <div className="space-y-4">
                {open.description ? <p className="whitespace-pre-line text-sm leading-relaxed text-text-secondary">{open.description}</p> : null}
                {open.video ? <Video video={open.video} name={open.name} /> : null}
                {open.cta || open.website ? (
                  <div className="flex flex-wrap gap-2">
                    {open.cta ? <Button asChild className="h-11"><a href={open.cta.url} target="_blank" rel="noopener noreferrer">{open.cta.label}</a></Button> : null}
                    {open.website ? <Button asChild variant="outline" className={cn("h-11", outline)}><a href={open.website} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Website</a></Button> : null}
                  </div>
                ) : null}
                {open.resources.length ? (
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {open.resources.map((r) => <li key={r.label + r.url}>{r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-surface-hover"><Download className="h-4 w-4 shrink-0 text-text-tertiary" /> <span className="truncate">{r.label}</span></a> : <p className="px-3 py-2.5 text-sm text-text-secondary">{r.label}</p>}</li>)}
                  </ul>
                ) : null}
                {open.reps.length ? <p className="text-sm text-text-secondary">At the stand: {open.reps.join(", ")}</p> : null}
                <ShareForm key={open.id} eventId={eventId} stand={open} />
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
