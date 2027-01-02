"use client";

import React, { useEffect, useState } from "react";
import { BedDouble, Plus } from "lucide-react";
import { LoadingArea } from "@geiger/ui";

import { EditorSectionHeader, EmptyState, LoadError, StatusPill, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { useProject } from "@/context/project-context";
import { Button } from "@geiger/ui/button";
import { Switch } from "@geiger/ui/switch";
import { useEventConfig } from "@/lib/events/use-event-config";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { conferenceApi } from "@/lib/supabase/conference";
import { HOUSING_STATUS_MAP } from "../conference/constants";

const TAB = "Housing & Travel";

// Picks which of the project's places to stay and travel options guests see on this event's page.
export function EventStaysSection({ event, headerItem }) {
  const { projectId } = useProject();
  const { setTab } = useWorkspaceUrl();
  const [stored, , save] = useEventConfig(event, "stayIds", []);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const picked = Array.isArray(stored) ? stored : [];

  useEffect(() => {
    let alive = true;
    conferenceApi.list(projectId, "housing").then((rows) => {
      if (!alive) return;
      setRecords(rows ?? []);
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const manage = <Button variant="outline" onClick={() => setTab(TAB)}><Plus className="h-4 w-4" /> Manage Options</Button>;
  const toggle = (id, on) => save(on ? [...picked, id] : picked.filter((x) => x !== id));

  return (
    <div className="space-y-6">
      <EditorSectionHeader title={headerItem?.label || TAB} description={headerItem?.desc} action={manage} />
      {loadFailed ? <LoadError what="this section" onRetry={retryLoad} />
        : loading ? <LoadingArea panel label="Loading housing and travel" />
        : !records.length ? (
          <div className="rounded-xl border border-border bg-surface-subtle">
            <EmptyState icon={BedDouble} title="No hotels or travel options yet" description="Add them under Housing & Travel, then choose here which ones guests of this event see." />
          </div>
        ) : (
          <>
            <ul className="space-y-2.5">
              {records.map((r) => (
                <li key={r.id} className="flex items-center gap-3 rounded-xl border border-border bg-surface-card p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{r.name}</p>
                    <p className="truncate text-xs text-text-secondary">{[r.config?.kind, r.config?.city].filter(Boolean).join(" · ")}</p>
                  </div>
                  <StatusPill status={r.status} map={HOUSING_STATUS_MAP} />
                  <Switch checked={picked.includes(r.id)} onCheckedChange={(on) => toggle(r.id, on)} aria-label={`Show ${r.name} on the event page`} />
                </li>
              ))}
            </ul>
            <p className="text-sm text-text-secondary">Guests see the name, type, address, nightly rate, booking link and notes. Room counts stay with your team.</p>
          </>
        )}
    </div>
  );
}
