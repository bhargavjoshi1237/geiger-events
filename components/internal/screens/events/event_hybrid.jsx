"use client";

import React, { useState } from "react";
import { Check, Loader2, MapPin, Monitor, Video } from "lucide-react";
import { toast } from "sonner";

import { EditorSectionHeader, Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { cn } from "@/lib/utils";
import { takesRsvp } from "@/lib/events/rsvp/rules";
import { useEventConfig } from "@/lib/events/use-event-config";
import { JOIN_LINK_PLACEHOLDER } from "@/lib/guest_emails/copy";

const FORMATS = [
  { value: "In-person", icon: MapPin, description: "Guests come to the venue." },
  { value: "Online", icon: Monitor, description: "Guests join by link. There is no venue." },
  { value: "Hybrid", icon: Video, description: "Some guests come, others join by link." },
];

const wholeNumber = (value) => (String(value).trim() === "" ? 0 : Math.max(0, Math.floor(Number(value) || 0)));

export function HybridModeSection({ event, headerItem, onPatch, onCommit }) {
  const [format, setFormat] = useState(FORMATS.some((f) => f.value === event?.type) ? event.type : "In-person");
  const [hybrid, setHybrid, saveHybrid, saving] = useEventConfig(event, "hybrid", {});
  // Older events were filled with a made-up address that never worked.
  const link = hybrid.joinLink?.includes(JOIN_LINK_PLACEHOLDER) ? "" : hybrid.joinLink || "";
  const set = (patch) => setHybrid({ ...hybrid, joinLink: link, ...patch });

  const choose = (type) => {
    setFormat(type);
    (onCommit || onPatch)?.({ type });
  };
  const save = () => {
    const joinLink = link.trim();
    if (joinLink && !/^https?:\/\/[^\s]+$/i.test(joinLink)) return toast.error("The join link must start with https://");
    saveHybrid({ joinLink, inPerson: wholeNumber(hybrid.inPerson ?? ""), online: wholeNumber(hybrid.online ?? "") }, { successMsg: "Saved." });
  };

  return (
    <div className="space-y-6">
      <EditorSectionHeader title={headerItem?.label || "Hybrid Mode"} description={headerItem?.desc} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Format">
        {FORMATS.map(({ value, icon: Icon, description }) => {
          const active = format === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => choose(value)}
              className={cn("flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors", active ? "border-border-strong bg-surface-card" : "border-border bg-transparent hover:bg-surface-card")}
            >
              <span className="flex w-full items-center justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface-subtle text-muted-foreground"><Icon className="h-4 w-4" /></span>
                {active ? <Check className="h-4 w-4 text-foreground" /> : null}
              </span>
              <span className="text-sm font-medium text-foreground">{value}</span>
              <span className="text-xs text-text-secondary">{description}</span>
            </button>
          );
        })}
      </div>

      {format !== "In-person" ? (
        <SectionCard title="Joining online" description="Stream with Zoom, YouTube, Teams or anything else that gives you a link.">
          <Field label="Join link" hint="Emailed to guests with their ticket, in the reminder, and whenever you change it. It isn't shown on the event page.">
            <Input type="url" placeholder="https://" value={link} onChange={(e) => set({ joinLink: e.target.value })} />
          </Field>
        </SectionCard>
      ) : null}

      {format === "Hybrid" ? (
        <SectionCard title="Places for each side" description={takesRsvp(event) ? "Guests choose how they'll join when they RSVP. Leave a side empty for no limit of its own. The event's total capacity still counts." : "This event sells tickets, so make one ticket for the room and one for online, and set how many of each you sell."}>
          {takesRsvp(event) ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Places in the room"><Input type="number" min={0} value={hybrid.inPerson || ""} onChange={(e) => set({ inPerson: e.target.value })} placeholder="No limit" /></Field>
              <Field label="Places online"><Input type="number" min={0} value={hybrid.online || ""} onChange={(e) => set({ online: e.target.value })} placeholder="No limit" /></Field>
            </div>
          ) : null}
        </SectionCard>
      ) : null}

      {format !== "In-person" ? (
        <div className="flex justify-end">
          <Button disabled={saving} onClick={save}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save</Button>
        </div>
      ) : null}
    </div>
  );
}
