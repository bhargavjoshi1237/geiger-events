"use client";

import React, { useEffect, useState } from "react";
import { ListChecks, Pencil, X } from "lucide-react";
import { Button } from "@geiger/ui/button";
import { Checkbox } from "@geiger/ui/checkbox";

import { MAX_BULK_EVENTS } from "@/lib/events/bulk_edit";
import { cn } from "@/lib/utils";

// Choosing several events in a list. Nothing shows until picking starts, then the whole row is the target.
// `shown` is what the filters leave, so nothing out of sight gets edited.
export function useEventPicks(shown, canPick) {
  const [on, setOn] = useState(false);
  const [ids, setIds] = useState(() => new Set());
  const open = shown.filter(canPick);
  const chosen = open.filter((e) => ids.has(e.id));
  const all = open.length > 0 && chosen.length === open.length;

  const stop = () => {
    setOn(false);
    setIds(new Set());
  };

  useEffect(() => {
    if (!on) return undefined;
    // An open menu or dialog takes Escape first, and a search box keeps its own.
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.target.closest?.("input, textarea")) return;
      setOn(false);
      setIds(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on]);

  return {
    on,
    chosen,
    all,
    empty: !open.length,
    canPick,
    has: (event) => ids.has(event.id),
    start: () => setOn(true),
    stop,
    toggle: (event) => {
      if (!canPick(event)) return;
      setOn(true);
      setIds((prev) => {
        const next = new Set(prev);
        if (!next.delete(event.id)) next.add(event.id);
        return next;
      });
    },
    toggleAll: () => setIds(new Set(all ? [] : open.map((e) => e.id))),
  };
}

// Tints chosen rows and fades the ones this person can't edit.
export const PICKING_ROWS =
  "select-none [&_tr:has([data-picked])]:bg-surface-active [&_tr:has([data-locked])]:cursor-not-allowed [&_tr:has([data-locked])]:opacity-50";

// Same box as the filters it sits beside.
export function PickButton({ picks }) {
  return (
    <Button
      variant="outline"
      size="icon"
      aria-label="Edit Several"
      title="Edit Several"
      aria-pressed={picks.on}
      onClick={picks.on ? picks.stop : picks.start}
      className={cn(
        "rounded-lg border-border bg-surface-card text-text-secondary hover:bg-surface-subtle hover:text-foreground",
        picks.on && "border-border-strong bg-surface-active text-foreground hover:bg-surface-active",
      )}
    >
      <ListChecks className="h-3.5 w-3.5" />
    </Button>
  );
}

// The round tick that slides in before a name. Only a picture: the row itself is what gets clicked or focused.
export function PickMark({ picks, event }) {
  const open = picks.canPick(event);
  const picked = picks.on && open && picks.has(event);
  return (
    <span
      aria-hidden
      data-picked={picked || undefined}
      data-locked={(picks.on && !open) || undefined}
      className={cn(
        "flex shrink-0 overflow-hidden transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none",
        picks.on ? "w-8 opacity-100" : "w-0 opacity-0",
      )}
    >
      {open ? <Checkbox checked={picked} tabIndex={-1} className="pointer-events-none size-5 rounded-full" /> : null}
    </span>
  );
}

export function PickBar({ picks, onEdit }) {
  const count = picks.chosen.length;
  const tooMany = count > MAX_BULK_EVENTS;
  return (
    <div
      role="region"
      aria-label="Edit several events"
      className="sticky bottom-4 z-20 mx-auto flex w-fit max-w-full items-center gap-1.5 rounded-[10px] border border-border bg-surface-dialog py-1.5 pl-3.5 pr-1.5 shadow-xl motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200"
    >
      <span aria-live="polite" className="mr-1.5 whitespace-nowrap text-sm font-medium tabular-nums text-foreground">
        {tooMany ? `${count} selected, ${MAX_BULK_EVENTS} at most` : count ? `${count} selected` : "Choose events to edit"}
      </span>
      <Button size="sm" variant="ghost" className="text-text-secondary hover:text-foreground" disabled={picks.empty} onClick={picks.toggleAll}>
        {picks.all ? "Clear" : "Select All"}
      </Button>
      {count ? (
        <Button size="sm" disabled={tooMany} onClick={onEdit}>
          <Pencil className="h-3.5 w-3.5 max-sm:hidden" />
          <span>
            Edit<span className="max-sm:sr-only"> Together</span>
          </span>
        </Button>
      ) : null}
      <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0 text-muted-foreground" aria-label="Stop selecting" onClick={picks.stop}>
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
