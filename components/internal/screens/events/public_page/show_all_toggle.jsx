"use client";

import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

// The "Show all / Show less" toggle under a list that collapses after its first few entries.
export function ShowAllToggle({ expanded, total, noun, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="group flex w-full items-center gap-4 py-2 text-xs font-semibold uppercase tracking-wider text-text-secondary transition-colors hover:text-foreground"
    >
      <span className="h-px flex-1 bg-border transition-colors group-hover:bg-border-strong" />
      <span className="flex items-center gap-1.5">
        {expanded ? "Show less" : `Show all ${total} ${noun}`}
        <ChevronDown
          className={cn("h-3.5 w-3.5 transition-transform duration-300", expanded && "rotate-180")}
        />
      </span>
      <span className="h-px flex-1 bg-border transition-colors group-hover:bg-border-strong" />
    </button>
  );
}
