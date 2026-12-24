"use client";

import React, { useEffect, useState } from "react";

import { Input, LogoLoading, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui";
import { Field } from "@/components/internal/shared/screen_kit";
import { useProject } from "@/context/project-context";
import { conferenceApi } from "@/lib/supabase/conference";
import { listEvents } from "@/lib/supabase/events";
import { SpeakerPicker } from "./agenda/session_dialog";

// Links a backstage room to an agenda session and its speakers, so the right people see it on their own pages.
export function BackstageLineup({ record, patch }) {
  const { projectId } = useProject();
  const [data, setData] = useState(null);
  const config = record.config || {};
  useEffect(() => {
    let alive = true;
    Promise.all([conferenceApi.list(projectId, "session"), conferenceApi.list(projectId, "speaker"), listEvents(projectId)]).then(([sessions, speakers, events]) => alive && setData({ sessions: sessions || [], speakers: speakers || [], events: events || [] }));
    return () => {
      alive = false;
    };
  }, [projectId]);
  if (!data) return <div className="py-6"><LogoLoading size={36} label="Loading sessions" /></div>;

  const set = (change) => patch({ config: { ...config, ...change } });
  const names = (ids) => ids.map((id) => data.speakers.find((s) => s.id === id)?.name).filter(Boolean);
  const eventName = (id) => data.events.find((e) => e.id === id)?.name || "";
  const pickSession = (id) => {
    const session = data.sessions.find((s) => s.id === id);
    if (!session) return set({ sessionId: "" });
    const speakerIds = session.config?.speakerIds || [];
    set({ sessionId: id, sessionTitle: session.name, eventId: session.config?.eventId || "", speakerIds, speakers: names(speakerIds) });
  };
  return (
    <div className="space-y-4">
      <Field label="Session" hint={config.eventId ? eventName(config.eventId) : "Picking one fills in the event and the speakers."}>
        <Select value={config.sessionId || "__none"} onValueChange={pickSession}>
          <SelectTrigger aria-label="Session"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__none">{config.sessionTitle && !config.sessionId ? `${config.sessionTitle} (typed)` : "No session"}</SelectItem>
            {data.sessions.map((s) => <SelectItem key={s.id} value={s.id}>{[s.name, eventName(s.config?.eventId)].filter(Boolean).join(" · ")}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Speakers in this room" hint={!config.speakerIds?.length && config.speakers?.length ? `Typed before: ${config.speakers.join(", ")}. Pick them here so they see the room.` : undefined}>
        <SpeakerPicker speakers={data.speakers} value={config.speakerIds || []} onChange={(speakerIds) => set({ speakerIds, speakers: names(speakerIds) })} />
      </Field>
      <Field label="Join link" hint="Your own Zoom, Meet or Teams link. Only the speakers above see it, on their page." htmlFor="bs-join">
        <Input id="bs-join" value={config.joinUrl || ""} onChange={(e) => set({ joinUrl: e.target.value })} placeholder="https://" />
      </Field>
    </div>
  );
}
