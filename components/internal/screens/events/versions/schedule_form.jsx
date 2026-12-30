"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";

import { Field, SettingRow } from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import { Button } from "@geiger/ui/button";
import { DialogFooter } from "@geiger/ui/dialog";
import { scheduleProblem } from "@/lib/events/versions/words";
import { safeZone } from "@/lib/meetings/time";
import { EventDatePicker, EventTimeField } from "../date_time_fields";

// When a version goes live and, if wanted, when the event goes back to what it was. Times are on the event's own clock.
export function ScheduleForm({ timezone, disabled, onSubmit, onBack }) {
  const [form, setForm] = useState({ startDate: "", startTime: "09:00", back: false, endDate: "", endTime: "09:00" });
  const [busy, setBusy] = useState(false);
  const set = (key) => (value) => setForm((now) => ({ ...now, [key]: value }));

  const submit = async (e) => {
    e.preventDefault();
    const problem = scheduleProblem(form, timezone);
    if (problem) return flagField(problem.field, problem.message);
    setBusy(true);
    await onSubmit({ starts: `${form.startDate}T${form.startTime}`, ends: form.back ? `${form.endDate}T${form.endTime}` : null });
    setBusy(false);
  };

  return (
    <form onSubmit={submit} className="grid min-w-0 gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Go live on"><EventDatePicker value={form.startDate} onChange={set("startDate")} /></Field>
        <Field label="Go live at"><EventTimeField value={form.startTime} onChange={set("startTime")} /></Field>
      </div>
      <SettingRow title="Go back afterwards" description="Puts back what was live before. Changes made in the meantime stay." checked={form.back} onCheckedChange={set("back")} className="py-0" />
      {form.back ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Go back on"><EventDatePicker value={form.endDate} onChange={set("endDate")} /></Field>
          <Field label="Go back at"><EventTimeField value={form.endTime} onChange={set("endTime")} /></Field>
        </div>
      ) : null}
      <p className="text-xs text-text-secondary">Times are in the event&apos;s time zone, {safeZone(timezone).replace(/_/g, " ")}. It can take a minute to change.</p>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onBack} disabled={busy}>Back</Button>
        <Button type="submit" disabled={busy || disabled}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Schedule</Button>
      </DialogFooter>
    </form>
  );
}
