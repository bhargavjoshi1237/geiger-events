"use client";

import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarCheck, CalendarDays, CalendarPlus, Check, ExternalLink, Loader2, MapPin, Plus, Search, UserRound } from "lucide-react";

import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, EmptyState, Input, SegmentedTabs, cn } from "@geiger/ui";
import { EmailSignIn } from "@/components/internal/screens/events/public_page/access/email_sign_in";
import { callJson } from "@/lib/messaging/post_json";
import { overlapsMine } from "@/lib/agenda/view";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
const outline = "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground";
const dayKey = (s) => s.date || s.day || "";

function Face({ speaker, size = "h-8 w-8" }) {
  return speaker.photo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={speaker.photo} alt="" className={cn("shrink-0 rounded-full object-cover ring-1 ring-border", size)} />
  ) : (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-surface-card text-text-tertiary ring-1 ring-border", size)}><UserRound className="h-4 w-4" /></span>
  );
}

function placeText(s) {
  if (s.mine === "waiting") return "You're on the waiting list";
  if (s.full) return s.waitlist ? "Full, with a waiting list" : "Full";
  if (s.left != null) return `${s.left} ${s.left === 1 ? "place" : "places"} left`;
  return s.limited ? "Limited places" : "";
}

function SessionRow({ session: s, clash, busy, onChange, onSpeaker }) {
  const mine = Boolean(s.mine);
  const closed = !mine && s.full && !s.waitlist;
  const note = placeText(s);
  return (
    <li className={cn("flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:gap-5", mine ? "border-border-strong bg-surface-hover" : "border-border bg-surface-subtle")}>
      <div className="flex shrink-0 items-baseline gap-2 sm:w-24 sm:flex-col sm:gap-0">
        <p className="text-sm font-semibold tabular-nums text-foreground">{s.start || "Time to come"}</p>
        {s.end ? <p className="text-xs tabular-nums text-text-tertiary">{s.end}</p> : null}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <h3 className="text-pretty text-base font-semibold leading-snug text-foreground">{s.title}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
            {s.live ? <span className="inline-flex items-center gap-1.5 font-medium text-foreground"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> On now</span> : null}
            {s.room ? <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {s.room}</span> : null}
            {s.track ? <span>{s.track}</span> : null}
            {note ? <span className="tabular-nums">{note}</span> : null}
          </p>
        </div>
        {s.description ? <p className="whitespace-pre-line text-sm leading-relaxed text-text-secondary">{s.description}</p> : null}
        {s.speakers.length ? (
          <div className="flex flex-wrap gap-2">
            {s.speakers.map((p) => (
              <button key={p.id} type="button" onClick={() => onSpeaker(p)} className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-surface-card px-2.5 py-1.5 text-left transition-colors hover:border-border-strong">
                <Face speaker={p} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground">{p.name}</span>
                  {p.title || p.company ? <span className="block truncate text-xs text-text-secondary">{[p.title, p.company].filter(Boolean).join(", ")}</span> : null}
                </span>
              </button>
            ))}
          </div>
        ) : s.speakerText ? <p className="text-sm text-foreground">{s.speakerText}</p> : null}
        {clash.length ? <p className="text-xs text-amber-700 dark:text-amber-300">{mine ? "Overlaps" : "Would overlap"} with {clash.map((c) => c.title).join(", ")}</p> : null}
      </div>
      <div className="shrink-0">
        <Button variant={mine ? "default" : "outline"} size="sm" disabled={busy || closed} aria-pressed={mine} onClick={() => onChange(s)} className={cn("h-11 w-full sm:h-9 sm:w-auto", mine ? "" : outline)}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mine ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {s.mine === "going" ? "On my schedule" : s.mine === "waiting" ? "Leave the list" : closed ? "Full" : s.full ? "Join the waiting list" : "Add"}
        </Button>
      </div>
    </li>
  );
}

// The published agenda: every session by day, and the signed-in guest's own schedule on top of it.
export function PublicAgenda({ eventId, initial, signedIn: startIn, guest: startGuest, email: startEmail, zoneLabel }) {
  const [sessions, setSessions] = useState(initial);
  const [who, setWho] = useState({ signedIn: startIn, guest: startGuest, email: startEmail });
  const [tab, setTab] = useState("all");
  const [day, setDay] = useState("");
  const [track, setTrack] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [asking, setAsking] = useState(false);
  const [speaker, setSpeaker] = useState(null);

  const mineCount = sessions.filter((s) => s.mine).length;
  const shownTab = tab === "mine" && who.signedIn ? "mine" : "all";
  const tracks = useMemo(() => [...new Set(sessions.map((s) => s.track).filter(Boolean))].sort(), [sessions]);
  const days = useMemo(() => [...new Map(sessions.map((s) => [dayKey(s), s.day || s.date || "Date to come"]))], [sessions]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions.filter((s) => (shownTab === "all" || s.mine) && (!day || dayKey(s) === day) && (!track || s.track === track)
      && (!q || `${s.title} ${s.description} ${s.room} ${s.track} ${s.speakerText} ${s.speakers.map((p) => `${p.name} ${p.company}`).join(" ")}`.toLowerCase().includes(q)));
  }, [sessions, shownTab, day, track, query]);
  const groups = days.map(([key, label]) => [key, label, visible.filter((s) => dayKey(s) === key)]).filter(([, , list]) => list.length);

  const change = async (session) => {
    if (!who.signedIn) return setAsking(true);
    setBusy(session.id);
    const res = await callJson(`/e/${eventId}/agenda/schedule`, { body: { sessionId: session.id, action: session.mine ? "leave" : "join" } });
    setBusy("");
    if (res.error) return toast.error(res.error);
    setSessions(res.sessions);
    toast.success(res.status === "waiting" ? "You're on the waiting list. We'll email you if a place opens." : res.status === "going" ? "Added to your schedule." : "Taken off your schedule.");
  };

  const signedIn = async () => {
    const res = await callJson(`/e/${eventId}/agenda/schedule`, { method: "GET" });
    if (res.error) return toast.error(res.error);
    setSessions(res.sessions);
    setWho({ signedIn: res.signedIn, guest: res.guest, email: res.email });
    setAsking(false);
    toast.success(res.guest ? "You're signed in." : `${res.email} has no ticket or registration for this event.`);
  };

  if (!sessions.length) return <EmptyState icon={CalendarDays} title="No sessions yet" description="The organizer is still putting the agenda together." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs tabs={[{ value: "all", label: "All sessions", icon: CalendarDays }, { value: "mine", label: `My schedule${mineCount ? ` (${mineCount})` : ""}`, icon: CalendarCheck }]} value={shownTab} onChange={(value) => (value === "mine" && !who.signedIn ? setAsking(true) : setTab(value))} />
        {shownTab === "mine" && mineCount ? (
          <Button asChild variant="outline" size="sm" className={outline}><a href={`${BASE}/e/${eventId}/agenda/my-schedule.ics`}><CalendarPlus className="h-4 w-4" /> Add to calendar</a></Button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
          <Input aria-label="Search the agenda" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search sessions and speakers" className="h-11 pl-9 sm:h-9" />
        </div>
        {days.length > 1 ? days.map(([key, label]) => (
          <Button key={key || "none"} type="button" size="sm" variant={day === key ? "default" : "outline"} aria-pressed={day === key} className={cn("h-11 sm:h-9", day === key ? "" : outline)} onClick={() => setDay(day === key ? "" : key)}>{label}</Button>
        )) : null}
        {tracks.length > 1 ? (
          <select aria-label="Track" value={track} onChange={(e) => setTrack(e.target.value)} className="h-11 max-w-full rounded-md border border-border bg-surface-card px-3 text-sm text-foreground sm:h-9">
            <option value="">All tracks</option>
            {tracks.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        ) : null}
      </div>

      {groups.length ? groups.map(([key, label, list]) => (
        <section key={key || "none"} className="space-y-3">
          <h2 className="flex items-baseline gap-2 text-sm font-semibold text-foreground">{label} {zoneLabel ? <span className="text-xs font-normal text-text-tertiary">Times in {zoneLabel}</span> : null}</h2>
          <ul className="space-y-2">
            {list.map((s) => <SessionRow key={s.id} session={s} clash={overlapsMine(s, sessions)} busy={busy === s.id} onChange={change} onSpeaker={setSpeaker} />)}
          </ul>
        </section>
      )) : (
        <EmptyState icon={CalendarDays} title={shownTab === "mine" && !mineCount ? "Your schedule is empty" : "Nothing matches"} description={shownTab === "mine" && !mineCount ? "Add sessions from the agenda and they show up here." : "Try another day, track or search."} />
      )}

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Sign in to build your schedule</DialogTitle>
            <DialogDescription>Use the email address you booked or registered with. We&apos;ll send you a code.</DialogDescription>
          </DialogHeader>
          <EmailSignIn eventId={eventId} onDone={signedIn} />
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(speaker)} onOpenChange={(open) => !open && setSpeaker(null)}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
          {speaker ? (
            <>
              <DialogHeader className="flex-row items-center gap-4 space-y-0 text-left">
                <Face speaker={speaker} size="h-16 w-16" />
                <div className="min-w-0">
                  <DialogTitle>{speaker.name}</DialogTitle>
                  <DialogDescription>{[speaker.title, speaker.company].filter(Boolean).join(", ") || "Speaker"}</DialogDescription>
                </div>
              </DialogHeader>
              {speaker.bio ? <p className="whitespace-pre-line text-sm leading-relaxed text-text-secondary">{speaker.bio}</p> : null}
              {speaker.links.length ? (
                <div className="flex flex-wrap gap-2">
                  {speaker.links.map((l) => <Button key={l.label} asChild variant="outline" size="sm" className={outline}><a href={l.href} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> {l.label}</a></Button>)}
                </div>
              ) : null}
              <div className="space-y-1.5">
                {sessions.filter((s) => s.speakers.some((p) => p.id === speaker.id)).map((s) => (
                  <p key={s.id} className="text-sm text-foreground">{s.title} <span className="text-text-secondary">{[s.day, s.start].filter(Boolean).join(", ")}</span></p>
                ))}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
