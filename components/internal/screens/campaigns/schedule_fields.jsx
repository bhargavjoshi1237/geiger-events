"use client";

import React from "react";

import { Field } from "@/components/internal/shared/screen_kit";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { eventStart } from "@/lib/push/server/time";
import { scheduleTime } from "@/lib/messaging/rules";
import { formatDateTime } from "./constants";

const UNITS = [{ value: 1440, label: "days" }, { value: 60, label: "hours" }, { value: 1, label: "minutes" }];

// An instant as this browser's own clock shows it, for a datetime-local input.
export const toLocalInput = (iso) => {
  const at = new Date(iso || NaN);
  return Number.isNaN(at.getTime()) ? "" : new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
export const fromLocalInput = (value) => {
  const at = new Date(value || NaN);
  return Number.isNaN(at.getTime()) ? "" : at.toISOString();
};

const unitOf = (minutes) => UNITS.find((u) => minutes > 0 && minutes % u.value === 0)?.value || 1440;

export function describeSchedule(schedule) {
  if (!["before_event", "after_event"].includes(schedule?.mode)) return "";
  const minutes = Number(schedule.minutes) || 0;
  const unit = unitOf(minutes);
  const count = minutes / unit;
  const word = UNITS.find((u) => u.value === unit).label;
  return `${count} ${count === 1 ? word.slice(0, -1) : word} ${schedule.mode === "before_event" ? "before" : "after"} the event starts`;
}

// "2 days before the event starts", kept as minutes.
export function LeadTime({ minutes, onChange, disabled, label = "How long" }) {
  const [unit, setUnit] = React.useState(() => unitOf(Number(minutes) || 1440));
  const count = Math.round((Number(minutes) || 0) / unit);
  return (
    <div className="flex max-w-xs items-end gap-2">
      <Field label={label} className="min-w-0 flex-1">
        <Input type="number" min={0} max={365} value={count} disabled={disabled} onChange={(e) => onChange(Math.max(0, Math.round(Number(e.target.value) || 0)) * unit)} className="bg-surface-card tabular-nums" />
      </Field>
      <Select value={String(unit)} disabled={disabled} onValueChange={(v) => { setUnit(Number(v)); onChange(count * Number(v)); }}>
        <SelectTrigger aria-label="Unit" className="w-32 bg-surface-card"><SelectValue /></SelectTrigger>
        <SelectContent>{UNITS.map((u) => <SelectItem key={u.value} value={String(u.value)}>{u.label}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

export function ScheduleFields({ schedule, onChange, event, disabled }) {
  const mode = schedule.mode || "now";
  const tied = mode === "before_event" || mode === "after_event";
  const start = event ? eventStart({ event_date: event.date, event_time: event.time, timezone: event.timezone }).start : null;
  const at = scheduleTime(schedule, start);
  return (
    <div className="space-y-5">
      <Field label="When to send" className="max-w-sm">
        <Select value={mode} disabled={disabled} onValueChange={(next) => onChange({ mode: next, ...(next.endsWith("_event") ? { minutes: schedule.minutes ?? 1440 } : {}), ...(next === "at" ? { at: schedule.at || "" } : {}) })}>
          <SelectTrigger className="bg-surface-card"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="now">When I press Send</SelectItem>
            <SelectItem value="at">On a date and time</SelectItem>
            <SelectItem value="before_event">Before the event starts</SelectItem>
            <SelectItem value="after_event">After the event starts</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {mode === "at" ? (
        <Field label="Send at" hint="In your own time zone." className="max-w-xs">
          <Input type="datetime-local" value={toLocalInput(schedule.at)} disabled={disabled} onChange={(e) => onChange({ mode: "at", at: fromLocalInput(e.target.value) })} className="bg-surface-card" />
        </Field>
      ) : null}
      {tied ? (
        <>
          <LeadTime key={mode} minutes={schedule.minutes} disabled={disabled} onChange={(minutes) => onChange({ mode, minutes })} />
          <p className="text-sm text-text-secondary">
            {!event ? "Choose the event under Audience." : !start ? "This event has no date yet." : `Goes out ${formatDateTime(at?.toISOString())} your time. If the event moves, this moves with it. If the event is cancelled, it isn't sent.`}
          </p>
        </>
      ) : null}
    </div>
  );
}
