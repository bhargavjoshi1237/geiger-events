"use client";

import React from "react";

import { Textarea } from "@geiger/ui";
import { Field } from "@/components/internal/shared/screen_kit";
import { EventDatePicker } from "@/components/internal/screens/events/date_time_fields";
import { speakerTasks } from "@/lib/conference/speaker";
import { PersonalLinkPanel } from "./personal_link";

const setter = (record, patch) => (key) => (value) => patch({ config: { ...(record.config || {}), [key]: value } });

// The speaker's own page as the team sees it: what's still missing, the link, and the parts they fill in.
export function SpeakerPageTab({ record, patch }) {
  const set = setter(record, patch);
  const config = record.config || {};
  const missing = speakerTasks(record, []).filter((t) => !t.done && t.key !== "slides").map((t) => t.label.toLowerCase());
  return (
    <div className="space-y-6">
      <PersonalLinkPanel kind="speaker" record={record} email={config.email} remind={record.status !== "Declined"}>
        <p className="text-sm text-text-secondary">{missing.length ? `Still missing: ${missing.join(", ")}.` : "They've filled everything in. Slides are under Files."}</p>
      </PersonalLinkPanel>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Needed by" hint="Shown on their page and in the email."><EventDatePicker value={config.deadline || ""} onChange={set("deadline")} /></Field>
        <Field label="Message at the top of their page" hint="Optional" className="sm:col-span-2"><Textarea rows={3} value={config.portalNote || ""} onChange={(e) => set("portalNote")(e.target.value)} /></Field>
        <Field label="What they need on stage" hint={config.avNone ? "They ticked “I don't need anything special”." : "They fill this in, or you can."} className="sm:col-span-2"><Textarea rows={3} value={config.avNeeds || ""} onChange={(e) => set("avNeeds")(e.target.value)} /></Field>
        <Field label="When they can make it" hint={config.anyTime ? "They ticked “any time during the event”." : "They fill this in, or you can."} className="sm:col-span-2"><Textarea rows={3} value={config.availability || ""} onChange={(e) => set("availability")(e.target.value)} /></Field>
      </div>
    </div>
  );
}
