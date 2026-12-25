"use client";

import React, { useMemo, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@geiger/ui/popover";
import { zoneLabel } from "@/lib/events/when";
import { cn } from "@/lib/utils";

const nameOf = (zone) => zone.replace(/_/g, " ").replace(/\//g, " / ");
const allZones = () => {
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return zones.includes("UTC") ? zones : ["UTC", ...zones];
};

// Every time zone, found by typing a city. `date` decides whether the offset shown is the summer or the winter one.
export function TimezoneSelect({ value, onChange, date, id, "aria-label": ariaLabel = "Time zone" }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const at = useMemo(() => (/^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) ? new Date(`${date}T12:00:00Z`) : new Date()), [date]);
  const zones = useMemo(() => (open ? allZones() : []), [open]);
  const wanted = query.trim().toLowerCase().replace(/[\s/_]+/g, " ");
  const found = zones.filter((zone) => zone.toLowerCase().replace(/[/_]+/g, " ").includes(wanted));
  const shown = found.slice(0, 80);

  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (!next) setQuery(""); }}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" aria-label={ariaLabel} className="w-full justify-between font-normal">
          <span className="min-w-0 truncate">{value ? `${nameOf(value)} (${zoneLabel(value, at) || value})` : "Choose a time zone"}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a city" aria-label="Search time zones" />
        <div className="mt-2 max-h-60 overflow-y-auto" role="listbox" aria-label="Time zones">
          {shown.map((zone) => (
            <button
              key={zone}
              type="button"
              role="option"
              aria-selected={zone === value}
              onClick={() => { onChange(zone); setOpen(false); setQuery(""); }}
              className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-surface-hover", zone === value && "bg-surface-card")}
            >
              <span className="min-w-0 flex-1 truncate">{nameOf(zone)}</span>
              <span className="shrink-0 text-xs text-text-tertiary">{zoneLabel(zone, at)}</span>
              {zone === value ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
            </button>
          ))}
          {shown.length ? null : <p className="px-2 py-3 text-sm text-text-secondary">No time zone matches. Try the nearest big city.</p>}
          {found.length > shown.length ? <p className="px-2 py-2 text-xs text-text-tertiary">Type to see the other {found.length - shown.length}.</p> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
TimezoneSelect.takesFieldId = true;
