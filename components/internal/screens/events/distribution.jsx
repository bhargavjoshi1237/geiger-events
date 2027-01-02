"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, Download } from "lucide-react";

import { SectionCard } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { publicEventCalendarUrl, publicWallCalendarUrl } from "@/lib/events/public_url";
import { buildEventICS, downloadICS, eventCalendarEntry } from "@/lib/portal/calendar";
import { getWallByProject } from "@/lib/supabase/event_wall";

function CodeBlock({ code }) {
  const copy = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(code).then(
        () => toast.success("Copied to clipboard."),
        () => toast.error("Couldn't copy."),
      );
    }
  };
  return (
    <div className="relative">
      <pre className="whitespace-pre-wrap break-all rounded-lg border border-border bg-background p-4 pr-12 text-xs leading-relaxed text-muted-foreground">
        <code>{code}</code>
      </pre>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Copy code"
        onClick={copy}
        className="absolute right-2 top-2 text-text-secondary hover:bg-surface-active hover:text-foreground"
      >
        <Copy className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

export function AddToCalendarSection({ event }) {
  const entry = eventCalendarEntry(event || {});
  const [wall, setWall] = useState(undefined);
  const projectId = event?.projectId;
  useEffect(() => {
    let alive = true;
    getWallByProject(projectId).then((row) => alive && setWall(row));
    return () => {
      alive = false;
    };
  }, [projectId]);

  return (
    <div className="space-y-6">
      <SectionCard
        title="Calendar button"
        description="Guests see this button on the event page and after booking. The file opens in Google, Apple and Outlook calendars."
      >
        <Button
          variant="outline"
          className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
          disabled={!buildEventICS(entry)}
          onClick={() => downloadICS(entry)}
        >
          <Download className="h-4 w-4" /> Download .ics
        </Button>
        {event?.date ? null : <p className="mt-2 text-xs text-text-secondary">Set the event date first.</p>}
      </SectionCard>

      <SectionCard title="Calendar link" description="Link to the calendar file from your own website or emails. It works while the event is published and not private.">
        <CodeBlock code={publicEventCalendarUrl(event?.id || "")} />
      </SectionCard>

      <SectionCard title="Subscribe link" description="A calendar feed of every public event on your Event Wall, so followers get new ones automatically.">
        {wall?.slug ? (
          <CodeBlock code={publicWallCalendarUrl(wall.slug)} />
        ) : wall === undefined ? (
          <p className="text-sm text-text-secondary">Checking your Event Wall…</p>
        ) : (
          <p className="text-sm text-text-secondary">Set up your Event Wall under Events → Event Wall to get this link.</p>
        )}
      </SectionCard>
    </div>
  );
}
