"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";

import { Field } from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import { Button } from "@geiger/ui/button";
import { DialogFooter } from "@geiger/ui/dialog";
import { Input } from "@geiger/ui/input";
import { nextName } from "@/lib/events/reuse/plan";
import { EventDatePicker } from "../date_time_fields";
import { PastEventPicker } from "./past_event_picker";

export function ReuseForm({ events, startId, busy, setBusy, onReuse, onClose }) {
  const [sourceId, setSourceId] = useState(startId || null);
  const [date, setDate] = useState("");
  const [typedName, setTypedName] = useState(null);
  const source = events.find((e) => e.id === sourceId) || null;
  const name = typedName ?? (source ? nextName(source.name, source.date, date, { copy: source.id === startId }) : "");

  const submit = async (e) => {
    e.preventDefault();
    if (!source) return flagField("Past event", "Pick the event to bring back.");
    if (!name.trim()) return flagField("New name", "Give the new event a name.");
    setBusy(true);
    const ok = await onReuse(source, { name: name.trim(), date });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field label="Past event" hint="Tickets, questions and page settings come along. Sales, the cover image and the gallery stay behind.">
        <PastEventPicker events={events} startId={startId} value={sourceId} onChange={setSourceId} disabled={busy} />
      </Field>
      <Field label="New date" hint="Leave it empty if you haven't picked one. We'll ask before you publish.">
        <EventDatePicker value={date} onChange={setDate} />
      </Field>
      <Field label="New name" htmlFor="reuse-name">
        <Input id="reuse-name" value={name} onChange={(e) => setTypedName(e.target.value)} placeholder="e.g. Summer Gala 2027" />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Create Draft
        </Button>
      </DialogFooter>
    </form>
  );
}
