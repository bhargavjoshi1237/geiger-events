"use client";

import React, { useEffect, useState } from "react";

import { LogoLoading } from "@geiger/ui";
import { StatusPill } from "@/components/internal/shared/screen_kit";
import { useProject } from "@/context/project-context";
import { speakerIdsOf } from "@/lib/agenda/sessions";
import { conferenceApi } from "@/lib/supabase/conference";
import { SESSION_STATUS_MAP } from "./constants";

// A speaker's sessions, read from the agenda so the two never disagree.
export function SpeakerSessions({ record }) {
  const { projectId } = useProject();
  const [sessions, setSessions] = useState(null);
  useEffect(() => {
    let alive = true;
    conferenceApi.list(projectId, "session").then((rows) => alive && setSessions((rows || []).filter((s) => speakerIdsOf(s).includes(record.id))));
    return () => {
      alive = false;
    };
  }, [projectId, record.id]);
  const old = Array.isArray(record.config?.sessions) ? record.config.sessions.filter(Boolean) : [];
  if (!sessions) return <div className="py-6"><LogoLoading size={36} label="Loading sessions" /></div>;
  return (
    <div className="space-y-3">
      {sessions.length ? (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface-card">
          {sessions.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{s.name}</p>
                <p className="truncate text-xs text-text-secondary">{[s.config?.day, [s.config?.startTime, s.config?.endTime].filter(Boolean).join(" – "), s.config?.room].filter(Boolean).join(" · ") || "No time yet"}</p>
              </div>
              <StatusPill status={s.status} map={SESSION_STATUS_MAP} />
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-text-secondary">Not on any session yet. Pick them under Speakers in a session in Agenda Builder.</p>}
      {old.length ? <p className="text-xs text-text-tertiary">Typed here before sessions were linked: {old.join(", ")}.</p> : null}
    </div>
  );
}
