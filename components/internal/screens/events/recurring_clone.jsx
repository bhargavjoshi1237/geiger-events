"use client";

import React, { useContext, useEffect, useState } from "react";
import { CalendarClock, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { DataTable, EmptyState, Field, SectionCard, SettingRow, SettingsList, StatusPill } from "@/components/internal/shared/screen_kit";
import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { AHEAD_OPTIONS, DAYS, datesToCreate, describeRule, normalizeRule } from "@/lib/events/recurrence";
import { useEventAccess } from "@/lib/events/use-event-access";
import { EventSavedContext } from "@/lib/events/use-event-config";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { postJson } from "@/lib/messaging/post_json";
import { listOccurrences } from "@/lib/supabase/events";
import { cn } from "@/lib/utils";

import { EventDatePicker } from "./date_time_fields";
import { EVENT_STATUS_MAP, formatDate } from "./sample_data";
import { Segmented } from "./theme_controls";

const ENDS_OPTIONS = [
  { key: "after", label: "After a number of dates" },
  { key: "on", label: "On a date" },
  { key: "never", label: "Never" },
];

// How a rule repeats. Shared by one event's schedule and a series'.
export function RepeatEnds({ rule, set, disabled }) {
  return (
    <>
      <Field label="Ends">
        <Segmented value={rule.ends} onChange={(value) => !disabled && set("ends")(value)} options={ENDS_OPTIONS} />
      </Field>
      {rule.ends === "after" ? (
        <Field label="Number of dates" hint="Counting the first one.">
          <Input type="number" min={1} max={366} disabled={disabled} className="sm:max-w-40" value={rule.count} onChange={(e) => set("count")(e.target.value)} />
        </Field>
      ) : null}
      {rule.ends === "on" ? (
        <Field label="Last possible date">
          <EventDatePicker value={rule.until} onChange={set("until")} />
        </Field>
      ) : null}
    </>
  );
}

export function RepeatOptions({ rule, set, disabled, canPublish }) {
  return (
    <>
      <Field label="Create events" hint="More are added every day as time passes.">
        <Select value={String(rule.aheadDays)} disabled={disabled} onValueChange={(value) => set("aheadDays")(Number(value))}>
          <SelectTrigger className="sm:max-w-60"><SelectValue /></SelectTrigger>
          <SelectContent>{AHEAD_OPTIONS.map((days) => <SelectItem key={days} value={String(days)}>{days === 365 ? "A year ahead" : `${days} days ahead`}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <SettingsList>
        <SettingRow
          title="Publish new dates straight away"
          description={canPublish ? "They go live with the same status as the event they copy. Off, they wait as drafts for you to check." : "Your role can't publish events, so new dates are drafts."}
          checked={rule.publish}
          disabled={disabled || (!canPublish && !rule.publish)}
          onCheckedChange={set("publish")}
        />
      </SettingsList>
    </>
  );
}

export function RecurringEventsSection({ event }) {
  const onSaved = useContext(EventSavedContext);
  const { openEventInTab } = useWorkspaceUrl();
  const { canEdit, canPublish } = useEventAccess(event?.id);
  const [rule, setRule] = useState(() => normalizeRule(event?.recurring));
  const [made, setMade] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (key) => (value) => setRule((r) => ({ ...r, [key]: value }));
  const copyOf = event?.occurrence?.sourceId;

  useEffect(() => {
    let alive = true;
    listOccurrences(event?.id).then((rows) => alive && setMade(rows));
    return () => {
      alive = false;
    };
  }, [event?.id]);

  const toggleDay = (day) => set("days")(rule.days.includes(day) ? rule.days.filter((d) => d !== day) : [...rule.days, day]);

  const save = async (active) => {
    if (active && rule.ends === "on" && !rule.until) {
      toast.error("Choose the last possible date.");
      return;
    }
    setSaving(true);
    const res = await postJson("/api/events/recurring", { eventId: event.id, rule: { ...rule, active } });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    setRule(res.rule);
    onSaved?.({ recurring: res.rule });
    if (!active) toast.success("Repeating is off. Events already created stay as they are.");
    else toast.success(res.created.length ? `${res.created.length} ${res.created.length === 1 ? "event" : "events"} created.` : "Schedule saved. No new dates are due yet.");
    setMade(await listOccurrences(event.id));
  };

  if (copyOf) {
    return (
      <EmptyState
        icon={CalendarClock}
        title="This event is one date of a repeating event"
        description="Changes here affect this date only. Change the schedule on the event it was copied from."
        action={<Button variant="outline" onClick={() => openEventInTab(copyOf)}><ExternalLink className="h-4 w-4" /> Open the Original</Button>}
      />
    );
  }

  const next = event?.date ? datesToCreate({ ...rule, active: true }, event.date, { timezone: event.timezone, taken: [event.date, ...(made || []).map((e) => e.occurrence?.date)] }).slice(0, 12) : [];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
      <SectionCard title="Schedule" description="Each date becomes its own event with its own tickets, guests and page, copied from this one.">
        {event?.date ? null : <p className="mb-4 text-sm text-text-secondary">Set this event&apos;s date first. It&apos;s the first date of the schedule.</p>}
        <div className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Repeats">
              <Select value={rule.freq} disabled={!canEdit} onValueChange={set("freq")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Daily</SelectItem>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label={{ daily: "Every (days)", weekly: "Every (weeks)", monthly: "Every (months)" }[rule.freq]}>
              <Input type="number" min={1} max={99} disabled={!canEdit} value={rule.interval} onChange={(e) => set("interval")(e.target.value)} />
            </Field>
          </div>

          {rule.freq === "weekly" ? (
            <Field label="On days" hint="With none chosen, it repeats on the same day as this event.">
              <div className="flex flex-wrap gap-2">
                {DAYS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    disabled={!canEdit}
                    aria-pressed={rule.days.includes(d)}
                    onClick={() => toggleDay(d)}
                    className={cn("h-9 w-12 rounded-md border text-sm font-medium transition-colors", rule.days.includes(d) ? "border-primary bg-primary/15 text-foreground" : "border-border bg-surface-card text-muted-foreground hover:bg-surface-active")}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </Field>
          ) : null}
          {rule.freq === "monthly" ? (
            <Field label="On">
              <Select value={rule.monthlyOn} disabled={!canEdit} onValueChange={set("monthlyOn")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="date">The same day of the month</SelectItem>
                  <SelectItem value="weekday">The same weekday, like the second Tuesday</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          ) : null}
          <RepeatEnds rule={rule} set={set} disabled={!canEdit} />
          <RepeatOptions rule={rule} set={set} disabled={!canEdit} canPublish={canPublish} />
        </div>
      </SectionCard>

      <div className="space-y-6">
        <SectionCard title={rule.active ? "Repeating" : "Not repeating yet"}>
          <p className="text-sm text-foreground">{describeRule(rule, event?.date)}</p>
          <p className="mt-1 text-xs text-text-secondary">Start time and time zone stay the same on every date, also when clocks change.</p>
          {canEdit ? (
            <div className="mt-4 grid gap-2">
              <Button disabled={saving || !event?.date} onClick={() => save(true)}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {rule.active ? "Save Schedule" : "Start Repeating"}
              </Button>
              {rule.active ? <Button variant="outline" disabled={saving} onClick={() => save(false)}>Stop Repeating</Button> : null}
            </div>
          ) : null}
          {next.length ? <p className="mt-4 text-xs text-text-secondary">Next to create: {next.map((d) => formatDate(d)).join(", ")}{next.length === 12 ? " and more" : ""}.</p> : null}
        </SectionCard>

        <SectionCard title="Created events" bodyPadding={false}>
          {made === null ? (
            <div className="flex justify-center py-8"><LogoLoading size={36} /></div>
          ) : (
            <DataTable
              columns={[
                { key: "date", header: "Date", render: (e) => <span className="font-medium text-foreground">{formatDate(e.date)}</span> },
                { key: "status", header: "Status", render: (e) => <StatusPill status={e.status} map={EVENT_STATUS_MAP} /> },
              ]}
              data={made}
              getRowKey={(e) => e.id}
              onRowClick={(e) => openEventInTab(e.id)}
              className="rounded-none border-0"
              empty={<EmptyState icon={CalendarClock} title="No dates created yet" description="They appear here once you start repeating." />}
            />
          )}
        </SectionCard>
      </div>
    </div>
  );
}
