"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Armchair, CalendarDays, Timer } from "lucide-react";

import {
  SectionCard,
  StatusPill,
  EmptyState,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { useProject } from "@/context/project-context";
import { listEvents } from "@/lib/supabase/events";

import { SettingsScreen } from "./settings_kit";
import { NumField as Num } from "./controls";
import { defaultReservedSeatingConfig, formatDate } from "./constants";

import { LogoLoading } from "@geiger/ui";
const SEAT_STATUS_MAP = {
  on: { label: "Seat map", dotClass: "bg-emerald-400" },
  off: { label: "No seat map", dotClass: "bg-slate-400", variant: "neutral" },
};

// Read-only: which of the project's events sell from a seat map.
function EventsReservedSeatingList() {
  const { projectId } = useProject();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);

  useEffect(() => {
    let alive = true;
    listEvents(projectId).then((rows) => {
      if (!alive) return;
      setEvents(rows ?? []);
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const rows = useMemo(
    () =>
      events.map((e) => ({
        id: e.id,
        name: e.name,
        date: e.date,
        on: !!e.seating?.seatMapId,
      })),
    [events],
  );

  if (loadFailed) return <LoadError what="your events" onRetry={retryLoad} />;

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-8 text-sm text-text-secondary">
        <LogoLoading size={40} label="Loading Events" />
      </div>
    );
  }

  if (!rows.length) {
    return (
      <EmptyState
        icon={Armchair}
        title="No events yet"
        description="Create an event, then pick a seat map for it under Seating on its edit page."
      />
    );
  }

  return (
    <SectionCard bare>
      <div className="divide-y divide-border">
        {rows.map((r) => (
          <div
            key={r.id}
            className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">
                {r.name}
              </p>
              <p className="text-xs text-text-secondary">{formatDate(r.date)}</p>
            </div>
            <StatusPill status={r.on ? "on" : "off"} map={SEAT_STATUS_MAP} />
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

// --- Edit sections -----------------------------------------------------------
// settings_kit renders each as an element, never calls it.

function SeatHoldSection({ config, set }) {
  return (
    <SectionCard bare>
      <Num
        label="Seat hold"
        hint="Minutes a buyer's seats stay theirs while they check out. Used by events that haven't set their own."
        value={config.holdMinutes ?? 10}
        onChange={(v) => set({ holdMinutes: v })}
        unit="min"
      />
    </SectionCard>
  );
}

const SECTIONS = [
  {
    key: "events",
    label: "Events",
    icon: CalendarDays,
    desc: "Events with a seat map let buyers pick their seats. Choose the map under Seating on the event's edit page.",
    render: EventsReservedSeatingList,
  },
  {
    key: "hold",
    label: "Seat hold",
    icon: Timer,
    desc: "How long seats are kept for someone who is buying.",
    render: SeatHoldSection,
  },
];

export function ReservedSeatingScreen() {
  return (
    <SettingsScreen
      module="reserved_seating"
      title="Reserved Seating"
      description="Which events sell seats from a map, and how long a seat is held during checkout. Draw the maps under Venues."
      defaultConfig={defaultReservedSeatingConfig}
      sections={SECTIONS}
    />
  );
}

export default ReservedSeatingScreen;
