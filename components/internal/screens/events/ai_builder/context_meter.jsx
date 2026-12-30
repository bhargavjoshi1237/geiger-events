"use client";

import React from "react";

import { Button } from "@geiger/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@geiger/ui/popover";

const RADIUS = 6;
const ROUND = 2 * Math.PI * RADIUS;
const count = (tokens) => (Math.round(tokens / 100) * 100).toLocaleString("en-US");

// How much of what the assistant can keep in mind this chat takes up.
export function ContextMeter({ context, working, onCompact }) {
  if (!context?.limit) return null;
  const share = Math.min(1, context.used / context.limit);
  const percent = Math.round(share * 100);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="ghost" className="gap-1.5 px-2 text-xs font-normal tabular-nums text-muted-foreground hover:text-foreground" aria-label={`This chat is ${percent}% full`} title="How full this chat is">
          <svg viewBox="0 0 16 16" className="size-4 -rotate-90" fill="none" strokeWidth="2" aria-hidden="true">
            <circle cx="8" cy="8" r={RADIUS} className="stroke-border-strong" />
            <circle cx="8" cy="8" r={RADIUS} stroke="currentColor" strokeDasharray={`${share * ROUND} ${ROUND}`} />
          </svg>
          {percent}%
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-72 space-y-3 rounded-xl p-3.5">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm font-medium leading-5 text-foreground">{percent}% full</p>
          <p className="text-xs leading-[18px] tabular-nums text-muted-foreground">{count(context.used)} of {count(context.limit)} tokens</p>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-border-strong" aria-hidden="true"><div className="h-full rounded-full bg-foreground" style={{ width: `${percent}%` }} /></div>
        <p className="text-pretty text-[13px] leading-5 text-muted-foreground">When it fills up, older messages are summed up and you carry on here. You can still read all of them.</p>
        <Button type="button" size="sm" variant="outline" className="w-full bg-transparent text-[13px]" disabled={working} onClick={onCompact}>Sum Up Now</Button>
      </PopoverContent>
    </Popover>
  );
}
