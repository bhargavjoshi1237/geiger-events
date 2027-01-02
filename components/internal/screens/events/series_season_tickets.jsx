"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Copy, ExternalLink, Loader2, Plus, Ticket, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Checkbox } from "@geiger/ui/checkbox";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { Textarea } from "@geiger/ui/textarea";
import { EmptyState, Field, LoadError, SectionCard, StatsBar } from "@/components/internal/shared/screen_kit";
import { eventMoment } from "@/lib/events/event_moment";
import { publicSeasonUrl } from "@/lib/events/public_url";
import { moneyText } from "@/lib/orders/money";
import { FEWEST_EVENTS, SEASON_STATUSES, splitSeason } from "@/lib/seasons/season";
import { createSeason, listSeasons, removeSeason, saveSeason } from "@/lib/supabase/seasons";

import { EventDatePicker } from "./date_time_fields";
import { formatDate } from "./sample_data";

// The calendar day of a moment, in the events' own time zone.
const dayOf = (at, timezone) => {
  if (!at) return "";
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone || undefined }).format(new Date(at));
  } catch {
    return String(at).slice(0, 10);
  }
};
const whole = (value, min, max, fallback) => (/^\d{1,4}$/.test(String(value)) ? Math.min(max, Math.max(min, Number(value))) : fallback);

function SeasonCard({ season, members, onSaved, onRemoved }) {
  const [draft, setDraft] = useState(season);
  const [busy, setBusy] = useState("");
  const chosen = members.filter((event) => draft.eventIds.includes(event.id));
  const { covered, left } = splitSeason(chosen);
  const reasons = new Map(left.map(({ event, reason }) => [event.id, reason]));
  const timezone = members[0]?.timezone;
  const changed = JSON.stringify(draft) !== JSON.stringify(season);
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const toggle = (id) => set({ eventIds: draft.eventIds.includes(id) ? draft.eventIds.filter((x) => x !== id) : [...draft.eventIds, id] });
  const url = publicSeasonUrl(season.id);

  const save = async () => {
    const next = { ...draft, name: draft.name.trim() || "Season ticket", percent: whole(draft.percent, 0, 90, season.percent), maxSeats: whole(draft.maxSeats, 1, 20, season.maxSeats) };
    if (next.status === "On sale" && covered.length < FEWEST_EVENTS) {
      toast.error("Choose at least two upcoming events that share a seat map before you put this on sale.");
      return;
    }
    setBusy("save");
    const saved = await saveSeason(next);
    setBusy("");
    if (!saved) {
      toast.error("Couldn't save the season ticket. You need permission to edit every event in it.");
      return;
    }
    setDraft(next);
    onSaved(next);
    toast.success("Season ticket saved.");
  };
  const remove = async () => {
    setBusy("remove");
    const removed = await removeSeason(season.id);
    setBusy("");
    if (!removed) toast.error("Couldn't remove the season ticket.");
    else {
      onRemoved(season.id);
      toast.success("Season ticket removed. Tickets already sold still work.");
    }
  };
  const copy = () => navigator.clipboard.writeText(url).then(() => toast.success("Link copied."), () => toast.error("Couldn't copy the link."));
  const id = (key) => `season-${season.id}-${key}`;

  return (
    <SectionCard
      title={season.name}
      description={season.status === "Draft" ? "Buyers can't see it until it's on sale." : "Buyers open it with its own link."}
      action={
        <div className="flex gap-1">
          <Button type="button" size="icon-sm" variant="ghost" aria-label="Copy link" title="Copy link" disabled={season.status === "Draft"} onClick={copy}><Copy className="h-4 w-4" /></Button>
          <Button type="button" size="icon-sm" variant="ghost" aria-label="Open page" title="Open page" disabled={season.status === "Draft"} onClick={() => window.open(url, "_blank", "noopener")}><ExternalLink className="h-4 w-4" /></Button>
          <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove" title="Remove" disabled={Boolean(busy)} onClick={remove}>{busy === "remove" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}</Button>
        </div>
      }
    >
      <div className="space-y-5">
        {season.sold.orders ? (
          <StatsBar
            stats={[
              { label: "Season tickets sold", value: season.sold.orders },
              { label: "Seats", value: season.sold.seats },
              { label: "Paid", value: moneyText(season.sold.amount, season.sold.currency || "usd") },
            ]}
          />
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor={id("name")}><Input id={id("name")} maxLength={120} value={draft.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Status" htmlFor={id("status")}>
            <Select value={draft.status} onValueChange={(status) => set({ status })}>
              <SelectTrigger id={id("status")}><SelectValue /></SelectTrigger>
              <SelectContent>{SEASON_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Percent off single tickets" hint="From 0 to 90. Each event's own price is the starting point." htmlFor={id("percent")}>
            <Input id={id("percent")} type="number" min={0} max={90} inputMode="numeric" value={draft.percent} onChange={(e) => set({ percent: e.target.value })} className="tabular-nums" />
          </Field>
          <Field label="Most seats in one purchase" hint="From 1 to 20" htmlFor={id("max")}>
            <Input id={id("max")} type="number" min={1} max={20} inputMode="numeric" value={draft.maxSeats} onChange={(e) => set({ maxSeats: e.target.value })} className="tabular-nums" />
          </Field>
          <Field label="On sale from" hint="Optional"><EventDatePicker value={dayOf(draft.opensAt, timezone)} onChange={(day) => set({ opensAt: eventMoment(day, timezone)?.toISOString() ?? null })} /></Field>
          <Field label="On sale until" hint="Optional. That day is included."><EventDatePicker value={dayOf(draft.closesAt, timezone)} onChange={(day) => set({ closesAt: eventMoment(day, timezone, { endOfDay: true })?.toISOString() ?? null })} /></Field>
        </div>
        {draft.opensAt || draft.closesAt ? <Button type="button" variant="outline" size="sm" onClick={() => set({ opensAt: null, closesAt: null })}>Clear The Dates</Button> : null}
        <Field label="Description" hint="Optional" htmlFor={id("description")}>
          <Textarea id={id("description")} rows={3} maxLength={2000} value={draft.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-foreground">Events</legend>
          <p className="text-sm text-text-secondary">They have to share one seat map. An event drops out by itself once it starts, so a late buyer pays only for what is left.</p>
          <div className="divide-y divide-border rounded-xl border border-border">
            {members.map((event) => (
              <label key={event.id} htmlFor={id(event.id)} className="flex cursor-pointer items-start gap-3 px-4 py-3">
                <Checkbox id={id(event.id)} className="mt-0.5" checked={draft.eventIds.includes(event.id)} onCheckedChange={() => toggle(event.id)} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-foreground">{event.name}</span>
                  <span className="block text-sm text-text-secondary">{formatDate(event.date)}{event.time ? ` · ${event.time}` : ""}</span>
                  {reasons.has(event.id) ? <span className="block text-sm text-text-secondary">Not included: {reasons.get(event.id)}</span> : null}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-sm text-text-secondary">Buyers give their name and email only. Questions on an event&apos;s own form, discount codes and the waiting room don&apos;t apply to season tickets.</p>
        <div className="flex items-center justify-end gap-3">
          <span className="text-sm text-text-secondary">{covered.length} {covered.length === 1 ? "event" : "events"} on sale</span>
          <Button type="button" disabled={!changed || Boolean(busy)} onClick={save}>{busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save Changes</Button>
        </div>
      </div>
    </SectionCard>
  );
}

// Season tickets of one series: the same seats at each of its events, sold in one purchase.
export function SeriesSeasonTickets({ series, members }) {
  const [seasons, setSeasons] = useState(undefined);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => listSeasons(series.id).then(setSeasons), [series.id]);
  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);

  const add = async () => {
    setAdding(true);
    const { covered } = splitSeason(members);
    const made = await createSeason({ projectId: series.projectId, seriesId: series.id, name: `${series.name} season ticket`.slice(0, 120), eventIds: covered.map((event) => event.id) });
    setAdding(false);
    if (!made) toast.error("Couldn't add a season ticket. You may not have permission to edit these events.");
    else setSeasons((prev) => [...prev, made]);
  };
  const addButton = (
    <Button type="button" disabled={adding || !members.length} onClick={add}>
      {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add Season Ticket
    </Button>
  );

  if (seasons === undefined) return <div className="flex justify-center py-16"><LogoLoading size={48} /></div>;
  if (seasons === null) return <LoadError what="season tickets" onRetry={() => { setSeasons(undefined); load(); }} />;
  if (!seasons.length) {
    return (
      <EmptyState
        icon={Ticket}
        title="No season tickets yet"
        description={members.length ? "Sell the same seat at every event of this series in one purchase, for less than single tickets." : "Add events to this series first."}
        action={addButton}
      />
    );
  }
  return (
    <div className="space-y-6">
      {seasons.map((season) => (
        <SeasonCard
          key={season.id}
          season={season}
          members={members}
          onSaved={(next) => setSeasons((prev) => prev.map((s) => (s.id === next.id ? next : s)))}
          onRemoved={(id) => setSeasons((prev) => prev.filter((s) => s.id !== id))}
        />
      ))}
      <div className="flex justify-end">{addButton}</div>
    </div>
  );
}
