"use client";

import React, { useState } from "react";
import { AlertTriangle, AlignLeft, CalendarClock, LayoutGrid, MapPin, Mic, Plus, Timer, Type, UsersRound, X } from "lucide-react";

import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch, Tabs, TabsList, TabsTrigger, Textarea,
} from "@geiger/ui";
import { flagField } from "@/components/internal/shared/flag_field";
import { IconInput } from "@/components/internal/shared/icon_input";
import { Field } from "@/components/internal/shared/screen_kit";
import { EventDatePicker, EventTimeField } from "@/components/internal/screens/events/date_time_fields";
import { clashesOf, dayLabelFor, toMinutes } from "@/lib/agenda/sessions";
import { eventEndWall } from "@/lib/events/when";
import { SESSION_STATUS_MAP } from "../constants";

const STATUS_VALUES = Object.keys(SESSION_STATUS_MAP);

export const EMPTY_SESSION = {
  name: "", status: "Draft", date: "", day: "", startTime: "", endTime: "", track: "", room: "", speaker: "", speakerIds: [], description: "",
  signup: "open", capacity: "", waitlist: true, checkIn: false, creditHours: "",
};
export const sessionToDraft = (s) => ({ ...EMPTY_SESSION, ...s.config, name: s.name, status: s.status });

function GroupLabel({ children }) {
  return <p className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary">{children}</p>;
}

function durationLabel(start, end) {
  const mins = (toMinutes(end) ?? 0) - (toMinutes(start) ?? 0);
  if (!start || !end || mins <= 0) return null;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
}

export function SpeakerPicker({ speakers, value, onChange }) {
  const picked = value.map((id) => speakers.find((p) => p.id === id)).filter(Boolean);
  const rest = speakers.filter((p) => !value.includes(p.id));
  if (!speakers.length) return <p className="text-xs text-text-secondary">Add people under Speakers to link them to sessions.</p>;
  return (
    <div className="space-y-2">
      {picked.length ? (
        <div className="flex flex-wrap gap-1.5">
          {picked.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-card py-1 pl-2 pr-1 text-xs font-medium text-foreground">
              {p.name}
              {p.status === "Declined" ? <span className="text-text-tertiary">(declined)</span> : null}
              <button type="button" aria-label={`Remove ${p.name}`} onClick={() => onChange(value.filter((id) => id !== p.id))} className="rounded p-0.5 text-text-tertiary hover:text-foreground"><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      ) : null}
      {rest.length ? (
        <Select value="" onValueChange={(id) => id && onChange([...value, id])}>
          <SelectTrigger aria-label="Add a speaker"><SelectValue placeholder="Add a speaker" /></SelectTrigger>
          <SelectContent>{rest.map((p) => <SelectItem key={p.id} value={p.id}>{[p.name || "Unnamed", p.config?.company].filter(Boolean).join(" · ")}</SelectItem>)}</SelectContent>
        </Select>
      ) : null}
    </div>
  );
}

function Toggle({ title, hint, checked, onChange }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-surface-card px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="text-xs text-text-secondary">{hint}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={title} />
    </div>
  );
}

// One session: when, where, who, and how guests join it. Warns while typing when its room or a speaker is already taken.
export function SessionDialog({ open, onOpenChange, initial, isEdit, onSave, event, sessions, speakers, sessionId = "new" }) {
  const [draft, setDraft] = useState(EMPTY_SESSION);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setDraft({ ...EMPTY_SESSION, ...(isEdit ? {} : { date: event?.date || "" }), ...(initial || {}) });
  }
  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));
  const clashes = open ? clashesOf({ id: sessionId, status: draft.status, config: { ...draft, day: dayLabelFor(draft.date) || draft.day, eventId: event?.id } }, sessions, speakers) : [];
  const lastDay = eventEndWall(event)?.date || event?.date;
  const outside = Boolean(draft.date && event?.date && (draft.date < event.date || draft.date > lastDay));

  const submit = () => {
    if (!draft.name.trim()) return flagField("Session title", "Give the session a title first.");
    const start = toMinutes(draft.startTime);
    const end = toMinutes(draft.endTime);
    if (end != null && start != null && end <= start) return flagField("End time", "The end has to be after the start.");
    if (draft.signup === "places" && !(Number(draft.capacity) >= 1)) return flagField("Places", "Enter how many people fit, or leave it open to every guest.");
    const names = draft.speakerIds.map((id) => speakers.find((p) => p.id === id)?.name).filter(Boolean);
    onSave({
      ...draft,
      day: dayLabelFor(draft.date) || draft.day.trim(),
      capacity: draft.signup === "places" ? Math.floor(Number(draft.capacity)) : "",
      creditHours: Number(draft.creditHours) > 0 ? Number(draft.creditHours) : "",
      // Display boards and the phone app read the names as text.
      speaker: names.length ? names.join(", ") : draft.speaker.trim(),
    });
    onOpenChange(false);
  };
  const duration = durationLabel(draft.startTime, draft.endTime);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl gap-0 overflow-hidden bg-background p-0">
        <DialogHeader className="flex-row items-center gap-3 space-y-0 border-b border-border p-5 text-left">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-subtle text-foreground">
            <CalendarClock className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <DialogTitle className="text-base">{isEdit ? "Edit session" : "Add session"}</DialogTitle>
            <DialogDescription className="text-xs">Drafts stay with your team. Scheduled and live sessions show on the published agenda.</DialogDescription>
          </div>
        </DialogHeader>

        <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div className="max-h-[65vh] overflow-y-auto">
            <div className="space-y-4 p-5">
              <Field label="Session title" htmlFor="ses-title">
                <IconInput icon={Type} id="ses-title" value={draft.name} onChange={(e) => set("name")(e.target.value)} placeholder="e.g. Keynote: The Road Ahead" autoFocus />
              </Field>
              <Field label="Status">
                <Tabs value={draft.status} onValueChange={set("status")}>
                  <TabsList className="w-full">{STATUS_VALUES.map((s) => <TabsTrigger key={s} value={s}>{s}</TabsTrigger>)}</TabsList>
                </Tabs>
              </Field>
            </div>

            <div className="space-y-4 border-t border-border bg-surface-subtle/30 p-5">
              <div className="flex items-center justify-between">
                <GroupLabel>Schedule</GroupLabel>
                {duration ? <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-card px-2 py-0.5 text-xs font-medium text-text-secondary"><Timer className="h-3 w-3" /> {duration}</span> : null}
              </div>
              <Field label="Date" hint={!draft.date && draft.day ? `Saved as “${draft.day}”. Pick a date so guests get reminders and calendar entries.` : outside ? "This is outside the event's own dates." : undefined}>
                <EventDatePicker value={draft.date} onChange={set("date")} />
              </Field>
              <div className="flex gap-4">
                <Field label="Start time" className="flex-1"><EventTimeField value={draft.startTime} onChange={set("startTime")} /></Field>
                <Field label="End time" className="flex-1"><EventTimeField value={draft.endTime} onChange={set("endTime")} /></Field>
              </div>
            </div>

            <div className="space-y-4 border-t border-border p-5">
              <GroupLabel>Room and speakers</GroupLabel>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Room"><IconInput icon={MapPin} value={draft.room} onChange={(e) => set("room")(e.target.value)} placeholder="e.g. Room 2B" /></Field>
                <Field label="Track"><IconInput icon={LayoutGrid} value={draft.track} onChange={(e) => set("track")(e.target.value)} placeholder="e.g. Main Stage" /></Field>
              </div>
              <Field label="Speakers" hint="Optional"><SpeakerPicker speakers={speakers} value={draft.speakerIds} onChange={set("speakerIds")} /></Field>
              {!draft.speakerIds.length ? (
                <Field label="Or type a name" hint="Optional"><IconInput icon={Mic} value={draft.speaker} onChange={(e) => set("speaker")(e.target.value)} placeholder="e.g. Ada Lovelace" /></Field>
              ) : null}
              {clashes.length ? (
                <div role="status" className="space-y-1 rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                  {clashes.map((c) => (
                    <p key={`${c.kind}${c.value}${c.with.id}`} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span><span className="font-medium">{c.value}</span> is already booked for {c.with.name} at this time.</span>
                    </p>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="space-y-4 border-t border-border bg-surface-subtle/30 p-5">
              <GroupLabel>Guests</GroupLabel>
              <Field label="Who can add it to their schedule">
                <Tabs value={draft.signup} onValueChange={set("signup")}>
                  <TabsList className="w-full">
                    <TabsTrigger value="open">Every guest</TabsTrigger>
                    <TabsTrigger value="places">Limited places</TabsTrigger>
                  </TabsList>
                </Tabs>
              </Field>
              {draft.signup === "places" ? (
                <>
                  <Field label="Places" htmlFor="ses-capacity">
                    <IconInput icon={UsersRound} id="ses-capacity" type="number" min="1" inputMode="numeric" value={draft.capacity} onChange={(e) => set("capacity")(e.target.value)} placeholder="e.g. 40" />
                  </Field>
                  <Toggle title="Waiting list" hint="When someone leaves, the next person gets the place and an email." checked={draft.waitlist !== false} onChange={set("waitlist")} />
                </>
              ) : null}
              <Toggle title="Check people in to this session" hint="Staff can pick it in the check-in scanner." checked={draft.checkIn === true} onChange={set("checkIn")} />
              <Field label="Credit hours" hint="Optional. Counted on certificates for people checked in to this session." htmlFor="ses-credit">
                <Input id="ses-credit" type="number" min="0" step="0.25" inputMode="decimal" value={draft.creditHours} onChange={(e) => set("creditHours")(e.target.value)} placeholder="e.g. 1.5" />
              </Field>
            </div>

            <div className="border-t border-border p-5">
              <Field label={<span className="inline-flex items-center gap-1.5"><AlignLeft className="h-3.5 w-3.5 text-text-tertiary" /> Description</span>} hint="Optional">
                <Textarea rows={3} value={draft.description} onChange={(e) => set("description")(e.target.value)} placeholder="What this session covers…" />
              </Field>
            </div>
          </div>

          <DialogFooter className="border-t border-border bg-surface-subtle/40 px-5 py-4">
            <Button type="button" variant="ghost" className="text-muted-foreground hover:bg-surface-active hover:text-foreground" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" className="bg-primary text-primary-foreground hover:bg-primary/90">{isEdit ? "Save Session" : <><Plus className="h-4 w-4" /> Add Session</>}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
