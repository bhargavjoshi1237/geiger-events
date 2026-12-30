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
        <Button type="button" size="sm" variant="ghost" className="gap-1.5 px-2 font-normal tabular-nums text-muted-foreground hover:text-foreground" aria-label={`This chat is ${percent}% full`} title="How full this chat is">
          <svg viewBox="0 0 16 16" className="size-4 -rotate-90" fill="none" strokeWidth="2" aria-hidden="true">
            <circle cx="8" cy="8" r={RADIUS} className="stroke-border-strong" />
            <circle cx="8" cy="8" r={RADIUS} stroke="currentColor" strokeDasharray={`${share * ROUND} ${ROUND}`} />
          </svg>
          {percent}%
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-72 space-y-3 p-3.5 text-sm">
        <div className="space-y-1">
          <p className="font-medium text-foreground">This chat is {percent}% full</p>
          <p className="tabular-nums text-text-secondary">{count(context.used)} of {count(context.limit)} tokens</p>
        </div>
        <p className="leading-relaxed text-text-secondary">When it fills up, older messages are summed up by themselves and you carry on here. You can still read all of them.</p>
        <Button type="button" size="sm" variant="outline" className="w-full" disabled={working} onClick={onCompact}>Sum Up Now</Button>
      </PopoverContent>
    </Popover>
  );
}
