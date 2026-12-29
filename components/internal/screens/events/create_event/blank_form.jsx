"use client";

import React, { useState } from "react";

import { Field } from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import { Button } from "@geiger/ui/button";
import { DialogFooter } from "@geiger/ui/dialog";
import { Input } from "@geiger/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { EventDatePicker, EventTimeField } from "../date_time_fields";

const EMPTY = { name: "", type: "In-person", visibility: "Public", date: "", time: "" };

export function BlankForm({ onCreate, onClose }) {
  const [draft, setDraft] = useState(EMPTY);
  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));

  const submit = (e) => {
    e.preventDefault();
    if (!draft.name.trim()) {
      flagField("Event name", "Give your event a name first.");
      return;
    }
    onCreate(draft);
    onClose();
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field label="Event name" htmlFor="evt-name">
        <Input id="evt-name" value={draft.name} onChange={(e) => set("name")(e.target.value)} placeholder="e.g. Autumn Design Meetup" autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Format">
          <Select value={draft.type} onValueChange={set("type")}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {["In-person", "Online", "Hybrid"].map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Visibility">
          <Select value={draft.visibility} onValueChange={set("visibility")}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {["Public", "Unlisted", "Private"].map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Date">
          <EventDatePicker value={draft.date} onChange={set("date")} />
        </Field>
        <Field label="Start time">
          <EventTimeField value={draft.time} onChange={set("time")} />
        </Field>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit">Create Event</Button>
      </DialogFooter>
    </form>
  );
}
