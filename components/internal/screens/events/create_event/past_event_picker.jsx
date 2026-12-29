"use client";

import React, { useMemo, useState } from "react";
import { Check, Search } from "lucide-react";

import { IconInput } from "@/components/internal/shared/icon_input";
import { cn } from "@/lib/utils";
import { formatDate } from "../sample_data";

// Searchable list of the project's events, newest first, with `startId` on top so an event picked beforehand is in view.
export function PastEventPicker({ events, startId, value, onChange, disabled, ...field }) {
  const [query, setQuery] = useState("");
  const sorted = useMemo(
    () => [...events].sort((a, b) => (b.id === startId) - (a.id === startId) || String(b.date).localeCompare(String(a.date))),
    [events, startId],
  );
  const term = query.trim().toLowerCase();
  const matches = term ? sorted.filter((e) => [e.name, e.venue, e.city, formatDate(e.date)].join(" ").toLowerCase().includes(term)) : sorted;

  // Enter picks the first match instead of sending the form.
  const onKeyDown = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (term && matches.length) onChange(matches[0].id);
  };

  return (
    <div className="space-y-2">
      <IconInput {...field} icon={Search} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown} placeholder="Search events…" disabled={disabled} />
      <div className="scrollbar-subtle max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border">
        {matches.length ? (
          matches.map((event) => {
            const picked = event.id === value;
            return (
              <button
                key={event.id}
                type="button"
                aria-pressed={picked}
                disabled={disabled}
                onClick={() => onChange(event.id)}
                className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-hover", picked && "bg-surface-hover")}
              >
                <span className="min-w-0 flex-1 break-words text-sm text-foreground">{event.name || "Untitled event"}</span>
                <span className="shrink-0 text-xs text-text-secondary">{formatDate(event.date) || "No date"}</span>
                <Check className={cn("h-4 w-4 shrink-0 text-foreground", !picked && "invisible")} />
              </button>
            );
          })
        ) : (
          <p className="px-3 py-3 text-sm text-text-secondary">No events match your search.</p>
        )}
      </div>
    </div>
  );
}

PastEventPicker.takesFieldId = true;
