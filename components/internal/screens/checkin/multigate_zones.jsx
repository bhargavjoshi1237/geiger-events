"use client";

import React, { useState } from "react";
import { Map, Plus, X } from "lucide-react";

import { SectionCard } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { newId } from "@/components/internal/screens/events/sample_data";
import { CheckinSettingsScreen } from "./checkin_kit";

function NamedList({ label, placeholder, items, onChange }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const name = draft.trim();
    if (!name) return;
    onChange([...(items || []), { id: newId(), name }]);
    setDraft("");
  };
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
          placeholder={placeholder}
        />
        <Button
          variant="outline"
          className="shrink-0 border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
          onClick={add}
        >
          <Plus className="h-4 w-4" /> Add
        </Button>
      </div>
      {items?.length ? (
        <div className="flex flex-wrap gap-2">
          {items.map((it) => (
            <span
              key={it.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-card px-3 py-1 text-sm text-foreground"
            >
              {it.name}
              <button
                type="button"
                aria-label={`Remove ${it.name}`}
                onClick={() => onChange(items.filter((x) => x.id !== it.id))}
                className="text-text-tertiary transition-colors hover:text-red-600 dark:hover:text-red-400"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-text-tertiary capitalize">No {label.toLowerCase()} yet.</p>
      )}
    </div>
  );
}

export function MultiGateZonesScreen() {
  return (
    <CheckinSettingsScreen
      title="Multi-gate & Zones"
      description="Several entrances and restricted areas on one ticket. List them here, then add them to each event under Check-in in the event editor."
      icon={Map}
      feature="multiGate"
      enableLabel="Multi-gate & zones"
      enableHint="Staff pick their gate or zone in the scanner, and each zone can be kept for some tickets."
    >
      {({ slice, set, enabled }) =>
        !enabled ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface-subtle px-6 py-12">
            <p className="text-center text-sm text-text-secondary">
              Turn on Multi-gate & zones to define entrances and restricted areas.
            </p>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard title="Gates" description="Entrances staff scan attendees through.">
              <NamedList
                label="Gates"
                placeholder="e.g. North entrance"
                items={slice.gates}
                onChange={(gates) => set({ gates })}
              />
            </SectionCard>
            <SectionCard title="Zones" description="Areas inside the venue. Choose which tickets open each one in the event editor.">
              <NamedList
                label="Zones"
                placeholder="e.g. Backstage"
                items={slice.zones}
                onChange={(zones) => set({ zones })}
              />
            </SectionCard>
          </div>
        )
      }
    </CheckinSettingsScreen>
  );
}

export default MultiGateZonesScreen;
