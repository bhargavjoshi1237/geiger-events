"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Hourglass, Loader2, Pause, Play } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import { LogoLoading } from "@geiger/ui";
import { EditorSectionHeader, Field, LoadError, SectionCard, SettingRow, SettingsList, StatsBar } from "@/components/internal/shared/screen_kit";
import { useEventConfig } from "@/lib/events/use-event-config";
import { EMPTY_WAITING_ROOM, WAITING_LIMITS, waitingRoom, wholeBetween } from "@/lib/events/waiting_room";
import { getWaitingOverview, setWaitingPaused } from "@/lib/supabase/waiting_room";

import { EventDatePicker, EventTimeField } from "./date_time_fields";

const REFRESH_MS = 10_000;

// Who is in the line right now, and the button that stops letting people in.
function LiveLine({ eventId }) {
  const [figures, setFigures] = useState(undefined);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const next = await getWaitingOverview(eventId);
    // A refresh that fails keeps the last numbers on screen.
    setFigures((prev) => next ?? prev ?? null);
  }, [eventId]);
  useEffect(() => {
    Promise.resolve().then(load);
    const timer = setInterval(() => document.visibilityState === "visible" && load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const toggle = async () => {
    const paused = !figures.paused;
    setBusy(true);
    const saved = await setWaitingPaused(eventId, paused);
    setBusy(false);
    if (!saved) {
      toast.error("Couldn't change the waiting room. You may not have permission to edit this event.");
      return;
    }
    setFigures((prev) => ({ ...prev, paused }));
    toast.success(paused ? "The line is paused. Buyers already in can finish." : "The line is moving again.");
  };

  if (figures === undefined) return <div className="flex justify-center py-8"><LogoLoading size={40} /></div>;
  if (figures === null) return <LoadError what="the waiting room" onRetry={() => { setFigures(undefined); load(); }} />;
  return (
    <div className="space-y-4">
      <StatsBar
        stats={[
          { label: "In line", value: figures.waiting },
          { label: "Buying now", value: figures.buying },
          { label: "Bought", value: figures.bought },
          { label: "Ran out of time", value: figures.ranOut },
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-sm text-text-secondary">
          {figures.paused ? "Paused. Nobody new gets in, and everyone keeps their place." : "Updates every 10 seconds while this page is open."}
        </p>
        <Button type="button" variant="outline" disabled={busy} onClick={toggle}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : figures.paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          {figures.paused ? "Let people in again" : "Pause the line"}
        </Button>
      </div>
    </div>
  );
}

export function EventWaitingRoomSection({ event, headerItem }) {
  const [cfg, setCfg, save] = useEventConfig(event, "waitingRoom", EMPTY_WAITING_ROOM);
  const [date = "", time = ""] = String(cfg.startsAt || "").split("T");
  const [day, setDay] = useState(date);
  const [clock, setClock] = useState(time);
  const room = waitingRoom({ ...event, waitingRoom: cfg });

  const commit = (patch) => save({ ...EMPTY_WAITING_ROOM, ...cfg, ...patch }, { successMsg: "Waiting room updated." });
  // The start counts only once it has both a date and a time.
  const setStart = (nextDay, nextClock) => {
    setDay(nextDay);
    setClock(nextClock);
    const startsAt = nextDay && nextClock ? `${nextDay}T${nextClock}` : "";
    if (startsAt !== (cfg.startsAt || "")) commit({ startsAt });
  };
  const number = (key, label, hint) => {
    const [, min, max] = WAITING_LIMITS[key];
    return (
      <Field label={label} hint={hint} htmlFor={`wr-${key}`}>
        <Input
          id={`wr-${key}`}
          type="number"
          min={min}
          max={max}
          inputMode="numeric"
          value={cfg[key] ?? EMPTY_WAITING_ROOM[key]}
          onChange={(e) => setCfg({ ...cfg, [key]: e.target.value })}
          onBlur={() => commit({ [key]: wholeBetween(cfg[key], WAITING_LIMITS[key]) })}
          className="tabular-nums"
        />
      </Field>
    );
  };

  return (
    <div className="space-y-6">
      <EditorSectionHeader title={headerItem?.label || "Waiting Room"} description={headerItem?.desc || "Line buyers up when a popular event goes on sale."} />

      <SettingsList>
        <SettingRow
          icon={Hourglass}
          title="Use a waiting room"
          description="Buyers wait their turn before they can choose tickets. When few people are buying, they go straight in."
          checked={room.on}
          onCheckedChange={(on) => commit({ enabled: on })}
        />
      </SettingsList>

      {room.on ? (
        <SectionCard title="Right Now">
          <LiveLine eventId={event.id} />
        </SectionCard>
      ) : null}

      <SectionCard title="Start" description="Everyone who comes before the start gets a random place in line, so nobody gains by refreshing. Later buyers queue behind them.">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Date">
              <EventDatePicker value={day} onChange={(value) => setStart(value, clock)} />
            </Field>
            <Field label="Time" htmlFor="wr-time">
              <EventTimeField id="wr-time" value={clock} onChange={(value) => setStart(day, value)} />
            </Field>
            {number("openMinutes", "Opens before the start", "In minutes")}
          </div>
          <p className="text-sm text-text-secondary">
            {day && !clock
              ? "Add a time as well, or the start isn't saved."
              : room.startsAt
                ? "Use the time your tickets go on sale. It's in the event's own time zone."
                : "Without a start there is no draw: buyers go in one after the other, in the order they come."}
          </p>
          {room.startsAt ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setStart("", "")}>Remove the start</Button>
          ) : null}
        </div>
      </SectionCard>

      <SectionCard title="Turns">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {number("atOnce", "Buyers at once", "The next person goes in when somebody is done")}
            {number("minutes", "Minutes to buy", "From 5 to 30")}
          </div>
          <Field label="Message while they wait" hint="Optional" htmlFor="wr-message">
            <Textarea
              id="wr-message"
              rows={3}
              maxLength={500}
              value={cfg.message || ""}
              onChange={(e) => setCfg({ ...cfg, message: e.target.value })}
              onBlur={() => commit({ message: String(cfg.message || "").trim() })}
              placeholder="e.g. Have your card ready. You can buy up to 4 tickets."
            />
          </Field>
        </div>
      </SectionCard>
    </div>
  );
}

export default EventWaitingRoomSection;
