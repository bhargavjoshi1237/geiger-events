"use client";

import React, { useEffect, useState } from "react";
import { Loader2, Users } from "lucide-react";

import { Field, SettingRow, SettingsList } from "@/components/internal/shared/screen_kit";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { GUEST_GROUP_OPTIONS } from "@/lib/messaging/people";
import { previewCampaignAudience } from "@/lib/supabase/campaigns";

const NONE = "none";
const n = (v) => Number(v || 0).toLocaleString("en-US");

export function EventSelect({ value, events, onChange, disabled, none = "No event", ...control }) {
  return (
    <Select value={value || NONE} disabled={disabled} onValueChange={(v) => onChange(v === NONE ? null : v)}>
      <SelectTrigger className="bg-surface-card" {...control}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{none}</SelectItem>
        {events.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}{e.when ? ` · ${e.when}` : ""}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
EventSelect.takesFieldId = true;

// Asks the server who this would reach, a moment after the last change.
export function useAudiencePreview(input, enabled = true) {
  const [state, setState] = useState({ loading: true });
  const key = JSON.stringify(input);
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    const id = setTimeout(() => {
      setState((s) => ({ ...s, loading: true }));
      previewCampaignAudience(JSON.parse(key)).then((res) => alive && setState({ loading: false, ...res }));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [key, enabled]);
  return state;
}

export function AudiencePreview({ preview }) {
  return (
    <div className="rounded-xl border border-border bg-surface-card p-4">
      <div className="flex items-center gap-2.5">
        {preview.loading ? <Loader2 className="h-4 w-4 animate-spin text-text-tertiary" /> : <Users className="h-4 w-4 text-text-tertiary" />}
        {preview.error ? (
          <p className="text-sm text-red-700 dark:text-red-300">{preview.error}</p>
        ) : preview.total === undefined ? (
          <p className="text-sm text-text-secondary">Counting people…</p>
        ) : (
          <p className="text-sm text-foreground"><span className="font-semibold tabular-nums">{n(preview.willGet)}</span> {preview.willGet === 1 ? "person" : "people"} would get this{preview.skipped ? `, ${n(preview.skipped)} would be left out` : ""}.</p>
        )}
      </div>
      {preview.reasons?.length ? (
        <ul className="mt-3 space-y-1 border-t border-border pt-3 text-sm text-text-secondary">
          {preview.reasons.map((r) => <li key={r.key} className="flex justify-between gap-4"><span>{r.label}</span><span className="tabular-nums">{n(r.people)}</span></li>)}
        </ul>
      ) : null}
      {preview.sample?.length ? <p className="mt-3 truncate border-t border-border pt-3 text-xs text-text-tertiary">Including {preview.sample.map((p) => p.name || p.address).join(", ")}</p> : null}
    </div>
  );
}

export function AudienceFields({ channel, type, audience, segmentId, eventId, segments, events, onChange, preview, disabled }) {
  const source = audience.source || "contacts";
  const isText = channel === "sms" || channel === "whatsapp";
  const consentOnly = audience.consentOnly ?? source === "contacts";
  const set = (patch) => onChange({ audience: { ...audience, ...patch } });
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Who it's for">
          <Select value={source} disabled={disabled} onValueChange={(v) => onChange({ audience: { source: v, ...(v === "event" ? { guests: "going" } : {}) }, ...(v === "contacts" ? {} : { segmentId: null }) })}>
            <SelectTrigger className="bg-surface-card"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="contacts">Contacts</SelectItem>
              <SelectItem value="event">Guests of an event</SelectItem>
              {!isText ? <SelectItem value="followers">People who follow you</SelectItem> : null}
            </SelectContent>
          </Select>
        </Field>
        {source === "contacts" ? (
          <Field label="Segment" hint="Segments are made under Segmentation.">
            <Select value={segmentId || "all"} disabled={disabled} onValueChange={(v) => onChange({ segmentId: v === "all" ? null : v })}>
              <SelectTrigger className="bg-surface-card"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All contacts</SelectItem>
                {segments.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
        {source === "event" ? (
          <Field label="Guests">
            <Select value={audience.guests || "going"} disabled={disabled} onValueChange={(guests) => set({ guests })}>
              <SelectTrigger className="bg-surface-card"><SelectValue /></SelectTrigger>
              <SelectContent>{GUEST_GROUP_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
        ) : null}
        <Field label={type === "invite" ? "Inviting them to" : "Event this is about"} hint={type === "invite" ? "People already going are left out." : source === "event" ? "Its guests get the message." : "Fills in the event tags."}>
          <EventSelect value={eventId} events={events} disabled={disabled} onChange={(id) => onChange({ eventId: id })} none={type === "invite" || source === "event" ? "Choose an event" : "No event"} />
        </Field>
      </div>
      {isText ? (
        <p className="text-sm text-text-secondary">Only people with &quot;SMS consent&quot; on their contact card are texted. Anyone who replies STOP is left out from then on.</p>
      ) : channel === "email" && source !== "followers" ? (
        <SettingsList>
          <SettingRow
            title="Only people who agreed to marketing email"
            description={source === "contacts" ? "Uses \"Email consent\" on each contact card. Turn this off only if you have another lawful reason to write to them." : "Leave this off for messages about the event itself, like reminders. Turn it on for marketing."}
            checked={consentOnly}
            disabled={disabled}
            onCheckedChange={(v) => set({ consentOnly: v })}
          />
        </SettingsList>
      ) : channel === "push" ? (
        <p className="text-sm text-text-secondary">Reaches people who use the Geiger Events app with the same email address and have notifications on.</p>
      ) : null}
      {preview ? <AudiencePreview preview={preview} /> : null}
    </div>
  );
}
