"use client";

import React, { useState } from "react";
import { ChevronDown, ListChecks, Search, ZoomIn } from "lucide-react";

import { Button, Checkbox, Input, Popover, PopoverContent, PopoverTrigger } from "@geiger/ui";
import { cn } from "@/lib/utils";

import { hasAll } from "./selection";

const checkedState = (chosen, seats) => (hasAll(chosen, seats) ? true : seats.some((seat) => chosen.has(seat.id)) ? "indeterminate" : false);

function PickRow({ label, name, count, checked, onToggle, children, className }) {
  return (
    <div className={cn("flex items-center gap-2 rounded-md px-2 py-1 hover:bg-surface-active", className)}>
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-0.5 text-sm text-foreground">
        <Checkbox checked={checked} onCheckedChange={onToggle} aria-label={label} className="data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary/40" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span className="shrink-0 text-xs tabular-nums text-text-tertiary">{count.toLocaleString("en-US")}</span>
      </label>
      {children}
    </div>
  );
}

// Every section and row as a list: the way to choose seats without the map, and to zoom to a section.
export function SectionsMenu({ index, chosen, onToggle, onZoom }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState(null);

  const text = query.trim().toLowerCase();
  const sections = open
    ? index.sections.filter((s) => index.seatsBySection.has(s.id) && (!text || String(s.name || "").toLowerCase().includes(text)))
    : [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground">
          <ListChecks className="h-4 w-4" /> Sections and Rows
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-0">
        <div className="relative border-b border-border p-2">
          <Search className="pointer-events-none absolute left-4.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a section" aria-label="Find a section" className="pl-9" />
        </div>
        <div className="max-h-80 overflow-y-auto overscroll-contain p-1.5">
          {sections.map((section) => {
            const seats = index.seatsBySection.get(section.id);
            const name = section.name || "Section";
            const expanded = openId === section.id;
            return (
              <div key={section.id}>
                <PickRow label={`Choose ${name}`} name={name} count={seats.length} checked={checkedState(chosen, seats)} onToggle={() => onToggle(seats)}>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Zoom to ${name}`}
                    onClick={() => {
                      setOpen(false);
                      onZoom(seats);
                    }}
                    className="text-text-secondary hover:text-foreground"
                  >
                    <ZoomIn />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Rows in ${name}`}
                    aria-expanded={expanded}
                    onClick={() => setOpenId(expanded ? null : section.id)}
                    className="text-text-secondary hover:text-foreground"
                  >
                    <ChevronDown className={cn("transition-transform", expanded && "rotate-180")} />
                  </Button>
                </PickRow>
                {expanded
                  ? index.rowsBySection.get(section.id).map((row) => (
                      <PickRow
                        key={row.key}
                        className="ml-6"
                        label={`Choose ${name} row ${row.rowLabel || "without a name"}`}
                        name={row.rowLabel ? `Row ${row.rowLabel}` : "No row name"}
                        count={row.seats.length}
                        checked={checkedState(chosen, row.seats)}
                        onToggle={() => onToggle(row.seats)}
                      />
                    ))
                  : null}
              </div>
            );
          })}
          {!sections.length ? <p className="px-2 py-6 text-center text-sm text-text-secondary">No section has that name.</p> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
