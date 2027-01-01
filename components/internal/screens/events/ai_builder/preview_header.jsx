"use client";

import React, { useState } from "react";
import { ArrowLeft, ExternalLink, History, Loader2, Monitor, Smartphone } from "lucide-react";

import { SearchInput, StatusPill } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@geiger/ui/popover";
import { SCREENS } from "@/lib/ai_builder/sections";
import { cn } from "@/lib/utils";
import { EVENT_STATUS_MAP } from "../sample_data";

const DEVICES = [{ key: "lg", label: "Desktop", icon: Monitor }, { key: "sm", label: "Phone", icon: Smartphone }];

function DeviceSwitch({ value, onChange }) {
  return (
    <div className="relative hidden shrink-0 items-center gap-0.5 rounded-lg border border-border p-px md:flex">
      <span aria-hidden="true" className={cn("absolute left-px top-px size-8 rounded-md bg-surface-hover transition-transform duration-[280ms] ease-[var(--fx-ease)] motion-reduce:transition-none", value === "sm" && "translate-x-[34px]")} />
      {DEVICES.map(({ key, label, icon: Icon }) => (
        <button key={key} type="button" aria-label={`${label} preview`} title={label} aria-pressed={value === key} onClick={() => onChange(key)}
          className={cn("relative flex size-8 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", value === key ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
          <Icon className="h-4 w-4" />
        </button>
      ))}
    </div>
  );
}

// Every section the editor has, so anything can be changed by hand without asking for it.
function EditMenu({ onEdit }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const shown = SCREENS.filter((screen) => screen.label.toLowerCase().includes(term));
  const pick = (key) => {
    setOpen(false);
    setSearch("");
    onEdit(key);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="bg-transparent px-3 text-[13px]">Edit</Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-0">
        <div className="border-b border-border p-2"><SearchInput expanded value={search} onChange={setSearch} placeholder="Find a section" /></div>
        <ul className="scrollbar-subtle max-h-80 overflow-y-auto p-1">
          {shown.map((screen) => (
            <li key={screen.key}>
              <button type="button" onClick={() => pick(screen.key)} className="w-full rounded-md px-2.5 py-1.5 text-left text-sm text-foreground outline-none transition-colors hover:bg-surface-active focus-visible:bg-surface-active">{screen.label}</button>
            </li>
          ))}
          {shown.length ? null : <li className="px-2.5 py-3 text-sm text-text-secondary">No section matches.</li>}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

// Takes the place of the usual header while the person chooses a part of the page. `adding` is while its picture is being taken.
export function PickHeader({ device, onDevice, adding, onCancel }) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 sm:px-4">
      <p role="status" className="flex min-w-0 flex-1 items-center gap-2 text-sm text-foreground">
        {adding ? <><Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />Adding it to your message</> : "Select the part of the page you mean"}
      </p>
      {adding ? null : (
        <>
          <DeviceSwitch value={device} onChange={onDevice} />
          <Button variant="outline" className="bg-transparent px-3 text-[13px]" onClick={onCancel}>Cancel</Button>
        </>
      )}
    </div>
  );
}

export function PreviewHeader({ event, device, onBack, onDevice, onEdit, onKeep, onPublish, onShare, onViewLive }) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 sm:px-4">
      <Button size="icon-sm" variant="ghost" className="-ml-2 -mr-1 hidden shrink-0 text-muted-foreground hover:text-foreground lg:inline-flex" aria-label="Back to the event editor" title="Event Editor" onClick={onBack}><ArrowLeft /></Button>
      <h1 className="ml-2 hidden min-w-0 truncate text-sm font-medium text-foreground sm:block">{event.name || "Untitled Event"}</h1>
      <StatusPill status={event.status} map={EVENT_STATUS_MAP} className="shrink-0 mt-1 ml-1.5" />
      <span className="flex-1" />
      <DeviceSwitch value={device} onChange={onDevice} />
      <Button variant="outline" size="icon" className="shrink-0 bg-transparent text-muted-foreground hover:text-foreground" title="Save as Version" aria-label="Save as Version" onClick={onKeep}><History /></Button>
      {event.status === "Draft" ? <Button variant="outline" size="icon" className="shrink-0 bg-transparent text-muted-foreground hover:text-foreground" title="Open Shared Page" aria-label="Open this page at a link anyone can see" onClick={onShare}><ExternalLink /></Button> : null}
      <EditMenu onEdit={onEdit} />
      {event.status === "Draft" ? (
        <Button className="px-3 text-[13px]" onClick={onPublish}>Publish</Button>
      ) : (
        <Button variant="outline" className="bg-transparent text-[13px]" onClick={onViewLive}><ExternalLink />View Page</Button>
      )}
    </div>
  );
}
