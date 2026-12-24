"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, ExternalLink } from "lucide-react";

import { SectionCard, SettingRow, SettingsList } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { useProject } from "@/context/project-context";
import { listEvents, updateEventMeta } from "@/lib/supabase/events";
import { EventPicker } from "./offline/event_picker";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

// The next event first, then the ones after it, then past ones from the latest back.
export function soonestFirst(events) {
  const today = new Date().toISOString().slice(0, 10);
  const rank = (e) => (!e.date ? 1 : e.date >= today ? 0 : 2);
  return [...events].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.date.localeCompare(a.date) : (a.date || "").localeCompare(b.date || "")));
}

export async function copyText(text, done = "Link copied.") {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error("Couldn't copy. Select the text and copy it yourself.");
  }
}

// One event's own switch for a check-in feature, and the address its page opens at.
// `flag` is { key, field, title, description }: the event setting that must also be on. `path` builds the page's address from the event.
export function EventLinkCard({ title, description, flag, path, note, children }) {
  const { projectId } = useProject();
  const [events, setEvents] = useState(null);
  const [eventId, setEventId] = useState("");
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    let alive = true;
    listEvents(projectId).then((rows) => {
      if (!alive) return;
      const list = soonestFirst((rows || []).filter((e) => e.status !== "Cancelled"));
      setOrigin(window.location.origin);
      setEvents(list);
      setEventId((id) => (list.some((e) => e.id === id) ? id : list[0]?.id || ""));
    });
    return () => {
      alive = false;
    };
  }, [projectId]);

  const event = events?.find((e) => e.id === eventId) || null;
  const on = !flag || event?.[flag.key]?.[flag.field] === true;
  const url = event && path ? `${origin}${BASE}${path(event)}` : "";

  const toggle = async (value) => {
    const next = { ...(event[flag.key] || {}), [flag.field]: value };
    const put = (bag) => setEvents((list) => list.map((e) => (e.id === event.id ? { ...e, [flag.key]: bag } : e)));
    put(next);
    if ((await updateEventMeta(event.id, { [flag.key]: next })) === false) {
      put(event[flag.key]);
      toast.error("Couldn't save. Try again.");
    }
  };

  return (
    <SectionCard title={title} description={description} action={events?.length ? <EventPicker events={events} value={eventId} onChange={setEventId} /> : null}>
      {events && !event ? <p className="text-sm text-text-secondary">Create an event first.</p> : null}
      {event ? (
        <div className="space-y-4">
          {flag ? (
            <SettingsList>
              <SettingRow title={flag.title} description={flag.description} checked={on} onCheckedChange={toggle} />
            </SettingsList>
          ) : null}
          {on && url ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input readOnly value={url} aria-label="Page address" onFocus={(e) => e.target.select()} className="h-10 flex-1 bg-surface-card font-mono text-xs" />
              <div className="flex gap-2">
                <Button variant="outline" className="h-10 border-border bg-transparent" onClick={() => copyText(url)}>
                  <Copy className="h-4 w-4" /> Copy
                </Button>
                <Button asChild variant="outline" className="h-10 border-border bg-transparent">
                  <a href={url} target="_blank" rel="noreferrer">
                    <ExternalLink className="h-4 w-4" /> Open
                  </a>
                </Button>
              </div>
            </div>
          ) : null}
          {on && note ? <p className="text-xs text-text-tertiary">{note}</p> : null}
          {on && children ? children(event) : null}
        </div>
      ) : null}
    </SectionCard>
  );
}

export default EventLinkCard;
