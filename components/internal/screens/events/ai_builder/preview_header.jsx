"use client";

import React, { useState } from "react";
import { ChevronDown, ExternalLink, Monitor, Smartphone } from "lucide-react";

import { SearchInput, StatusPill } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@geiger/ui/popover";
import { SCREENS } from "@/lib/ai_builder/sections";
import { cn } from "@/lib/utils";
import { EVENT_STATUS_MAP } from "../sample_data";

const DEVICES = [{ key: "lg", label: "Desktop", icon: Monitor }, { key: "sm", label: "Phone", icon: Smartphone }];

function DeviceSwitch({ value, onChange }) {
  return (
    <div className="hidden shrink-0 items-center rounded-lg border border-border bg-surface-card p-0.5 md:flex">
      {DEVICES.map(({ key, label, icon: Icon }) => (
        <button key={key} type="button" aria-label={`${label} preview`} title={label} aria-pressed={value === key} onClick={() => onChange(key)}
          className={cn("rounded-md px-2 py-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", value === key ? "bg-surface-active text-foreground" : "text-text-secondary hover:text-foreground")}>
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
        <Button size="sm" variant="outline">Edit<ChevronDown /></Button>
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

export function PreviewHeader({ event, device, onDevice, onEdit, onPublish, onViewLive }) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border/70 px-3 sm:px-4">
      <h1 className="hidden min-w-0 truncate text-sm font-medium text-foreground sm:block">{event.name || "Untitled Event"}</h1>
      <StatusPill status={event.status} map={EVENT_STATUS_MAP} className="shrink-0" />
      <span className="flex-1" />
      <DeviceSwitch value={device} onChange={onDevice} />
      <EditMenu onEdit={onEdit} />
      {event.status === "Draft" ? (
        <Button size="sm" aria-label="Check and Publish" onClick={onPublish}><span className="hidden sm:inline">Check and Publish</span><span className="sm:hidden">Publish</span></Button>
      ) : (
        <Button size="sm" variant="outline" onClick={onViewLive}><ExternalLink />View Page</Button>
      )}
    </div>
  );
}
