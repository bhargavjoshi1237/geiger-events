"use client";

import React, { useState } from "react";
import { toast } from "sonner";

import { SectionCard } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { scheduleWords, titleOf } from "@/lib/events/versions/words";
import { cancelVersionSchedule } from "@/lib/supabase/event_versions";

const ACTIONS = {
  waiting: { label: "Cancel Schedule", done: "Schedule cancelled." },
  live: { label: "Keep It Live", done: "It stays live now." },
};
const DISMISS = { label: "Dismiss" };

// What is set to go live, what is live for now, and anything that didn't go as set until someone has seen it.
export function SchedulesCard({ schedules, timezone, onChanged }) {
  const [busy, setBusy] = useState(null);
  if (!schedules.length) return null;

  const act = async (schedule, { done }) => {
    setBusy(schedule.id);
    const ok = await cancelVersionSchedule(schedule);
    setBusy(null);
    if (ok === true) {
      if (done) toast.success(done);
    } else toast.error(ok === false ? "This schedule just moved on. Look at it once more." : "Couldn't save that. Try again.");
    onChanged();
  };

  return (
    <SectionCard title="Scheduled">
      <ul className="-my-3 divide-y divide-border">
        {schedules.map((schedule) => {
          const action = ACTIONS[schedule.state] || DISMISS;
          const [first, ...rest] = scheduleWords(schedule, timezone);
          return (
            <li key={schedule.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 break-words">
                <p className="text-sm font-medium text-foreground">{titleOf(schedule)}</p>
                <p className={schedule.state === "refused" ? "text-sm text-destructive-text" : "text-sm text-text-secondary"}>{first}</p>
                {rest.map((line) => <p key={line} className="text-sm text-text-secondary">{line}</p>)}
              </div>
              <Button size="sm" variant="outline" className="shrink-0 self-start sm:self-auto" aria-label={`${action.label}: ${titleOf(schedule)}`} disabled={busy === schedule.id} onClick={() => act(schedule, action)}>{action.label}</Button>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}
