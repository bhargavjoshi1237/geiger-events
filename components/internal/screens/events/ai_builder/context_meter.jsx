"use client";

import React from "react";

import { Button } from "@geiger/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@geiger/ui/popover";
import { Bar } from "./parts";

const RADIUS = 6;
const ROUND = 2 * Math.PI * RADIUS;
// Below this the ring says enough on its own.
const NEARLY_FULL = 0.7;

// How much of what the assistant can keep in mind this chat takes up. `context` only counts what was said.
export function ContextMeter({ context, working, onCompact }) {
  if (!context?.limit) return null;
  const share = Math.min(1, context.used / context.limit);
  const percent = Math.round(share * 100);
  const label = `This chat is ${percent}% full`;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="ghost" className="min-w-8 gap-1.5 px-2 text-xs font-normal tabular-nums text-muted-foreground hover:text-foreground" aria-label={label} title={label}>
          <svg viewBox="0 0 16 16" className="size-4 -rotate-90" fill="none" strokeWidth="2" aria-hidden="true">
            <circle cx="8" cy="8" r={RADIUS} className="stroke-border-strong" />
            <circle cx="8" cy="8" r={RADIUS} stroke="currentColor" strokeDasharray={`${share * ROUND} ${ROUND}`} />
          </svg>
          {share >= NEARLY_FULL ? `${percent}%` : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-72 space-y-3 rounded-xl p-3.5">
        <p className="text-sm font-medium leading-5 text-foreground">{label}</p>
        <Bar share={share} />
        <p className="text-pretty text-[13px] leading-5 text-muted-foreground">When it fills up, older messages are summed up and you carry on here. You can still read all of them.</p>
        <Button type="button" size="sm" variant="outline" className="w-full bg-transparent text-[13px]" disabled={working} onClick={onCompact}>Sum Up Now</Button>
      </PopoverContent>
    </Popover>
  );
}
