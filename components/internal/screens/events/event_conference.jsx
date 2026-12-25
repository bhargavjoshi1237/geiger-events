"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Mic, Plus } from "lucide-react";

import { EditorSectionHeader, StatusPill, LoadError, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Switch } from "@geiger/ui/switch";
import { Avatar, AvatarFallback } from "@geiger/ui/avatar";
import { cn } from "@/lib/utils";
import { useEventConfig } from "@/lib/events/use-event-config";
import { useProject } from "@/context/project-context";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { conferenceApi } from "@/lib/supabase/conference";
import { SPEAKER_STATUS_MAP } from "../conference/constants";
import { initials } from "./sample_data";

import { LoadingArea } from "@geiger/ui";
function AttachRecordsSection({
  event,
  headerItem,
  module,
  metaKey,
  statusMap,
  subtitle,
  icon: Icon,
  tabTitle,
  fallbackTitle,
  fallbackDesc,
  note = "",
  shape = "circle",
}) {
  const { projectId } = useProject();
  const { setTab } = useWorkspaceUrl();
  const [stored, , save] = useEventConfig(event, metaKey, []);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);

  useEffect(() => {
    let alive = true;
    conferenceApi.list(projectId, module).then((rows) => {
      if (!alive) return;
      setRecords(rows ?? []);
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, module, attempt, setLoadFailed]);

  const selected = useMemo(() => (Array.isArray(stored) ? stored : []), [stored]);
  // Attached records first, in the order the event page shows them.
  const chosen = useMemo(() => {
    const byId = new Map(records.map((r) => [r.id, r]));
    return selected.map((id) => byId.get(id)).filter(Boolean);
  }, [records, selected]);
  const listed = [...chosen, ...records.filter((r) => !selected.includes(r.id))];

  const toggle = (id) => {
    save(
      selected.includes(id)
        ? selected.filter((x) => x !== id)
        : [...selected, id],
    );
  };

  const move = (index, step) => {
    const ids = chosen.map((r) => r.id);
    [ids[index], ids[index + step]] = [ids[index + step], ids[index]];
    save(ids);
  };

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || fallbackTitle}
        description={headerItem?.desc || fallbackDesc}
        action={
          <Button
            variant="outline"
            onClick={() => setTab(tabTitle)}
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
          >
            <Plus className="h-4 w-4" /> Manage {tabTitle.toLowerCase()}
          </Button>
        }
      />

      {loadFailed ? (
        <LoadError what="this section" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label={`Loading ${tabTitle.toLowerCase()}`} />
      ) : records.length === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-border bg-surface-card px-6 py-10">
          <p className="text-sm text-text-secondary capitalize">
            No {tabTitle.toLowerCase()} in this project yet.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setTab(tabTitle)}
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
          >
            <Plus className="h-4 w-4" /> Create one
          </Button>
        </div>
      ) : (
        <>
          <p className="text-xs text-text-secondary">
            {chosen.length ? `${chosen.length} on the event page, in this order. ${note}` : `Nobody is chosen, so the event page doesn't show ${tabTitle.toLowerCase()}.`}
          </p>
          <div className="space-y-2.5">
            {listed.map((r, i) => {
              const on = i < chosen.length;
              return (
                <div
                  key={r.id}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border border-border bg-surface-card p-3 transition-opacity",
                    on ? "" : "opacity-60",
                  )}
                >
                  {r.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={r.coverUrl}
                      alt=""
                      className={cn(
                        "h-10 w-10 shrink-0 border border-border object-cover",
                        shape === "circle" ? "rounded-full" : "rounded-md",
                      )}
                    />
                  ) : (
                    <Avatar
                      className={cn(
                        "h-10 w-10 shrink-0 border border-border",
                        shape === "circle" ? "" : "rounded-md",
                      )}
                    >
                      <AvatarFallback
                        className={cn(
                          "bg-surface-subtle text-xs text-muted-foreground",
                          shape === "circle" ? "" : "rounded-md",
                        )}
                      >
                        {Icon ? <Icon className="h-4 w-4" /> : initials(r.name || "?")}
                      </AvatarFallback>
                    </Avatar>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {r.name}
                    </p>
                    {subtitle(r) ? (
                      <p className="truncate text-xs text-text-secondary">{subtitle(r)}</p>
                    ) : null}
                  </div>
                  {statusMap ? (
                    <StatusPill status={r.status} map={statusMap} />
                  ) : null}
                  <div className="flex shrink-0 items-center gap-1 self-center">
                    {on && chosen.length > 1 ? (
                      <>
                        <Button variant="ghost" size="icon-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${r.name} up`}><ArrowUp className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon-sm" disabled={i === chosen.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${r.name} down`}><ArrowDown className="h-4 w-4" /></Button>
                      </>
                    ) : null}
                    <Switch
                      checked={on}
                      onCheckedChange={() => toggle(r.id)}
                      aria-label={on ? `Remove ${r.name}` : `Attach ${r.name}`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

export function EventSpeakersSection({ event, headerItem }) {
  return (
    <AttachRecordsSection
      event={event}
      headerItem={headerItem}
      module="speaker"
      metaKey="speakerIds"
      statusMap={SPEAKER_STATUS_MAP}
      icon={Mic}
      tabTitle="Speakers"
      fallbackTitle="Speakers"
      fallbackDesc="Attach speakers from your Conference roster to this event's line-up."
      note="Anyone marked Declined is left out."
      subtitle={(r) => [r.config?.title, r.config?.company].filter(Boolean).join(" · ")}
    />
  );
}

export default EventSpeakersSection;
