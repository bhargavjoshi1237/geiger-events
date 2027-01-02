"use client";

import React from "react";
import { toast } from "sonner";
import { BellRing, Copy, ExternalLink, Globe, LayoutList, UsersRound } from "lucide-react";

import { Button } from "@geiger/ui";
import { SectionCard, SettingRow, SettingsList } from "@/components/internal/shared/screen_kit";
import { DEFAULT_AGENDA_PAGE } from "@/lib/agenda/view";
import { useEventConfig } from "@/lib/events/use-event-config";
import { publicEventUrl } from "@/lib/events/public_url";

const outline = "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground";

// Whether guests can see this event's agenda, and what they can do with it.
export function AgendaPageCard({ event, hasSessions, onPatch }) {
  const [saved, , save, saving] = useEventConfig(event, "agendaPage", DEFAULT_AGENDA_PAGE, onPatch);
  const page = { ...DEFAULT_AGENDA_PAGE, ...saved };
  const url = `${publicEventUrl(event.id)}/agenda`;
  const set = (key) => (value) => save({ ...page, [key]: value });
  const copy = () => navigator.clipboard.writeText(url).then(() => toast.success("Link copied."), () => toast.error("Couldn't copy the link."));

  return (
    <SectionCard
      title="Agenda page"
      description={page.published && !hasSessions ? "It's on, but no session is Scheduled or Live yet, so guests see an empty page." : "Guests see Scheduled and Live sessions, and can build their own schedule."}
      action={
        <div className="flex gap-2">
          {page.published ? <Button variant="outline" size="sm" className={outline} onClick={copy}><Copy className="h-4 w-4" /> Copy Link</Button> : null}
          <Button asChild variant="outline" size="sm" className={outline}><a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> {page.published ? "Open" : "Preview"}</a></Button>
        </div>
      }
    >
      <SettingsList>
        <SettingRow icon={Globe} title="Publish the agenda" description="Adds an Agenda button to the event page." checked={page.published} disabled={saving} onCheckedChange={set("published")} />
        {page.published ? (
          <>
            <SettingRow icon={LayoutList} title="Show it in the event page's Schedule section" description="Replaces the items typed in the event editor while it's on." checked={page.onEventPage} disabled={saving} onCheckedChange={set("onEventPage")} />
            <SettingRow icon={UsersRound} title="Show how many places are left" description="Off, guests only see when a session is full." checked={page.showPlaces} disabled={saving} onCheckedChange={set("showPlaces")} />
            <SettingRow icon={BellRing} title="Email people the day before" description="One email per day with the sessions on their schedule." checked={page.remind} disabled={saving} onCheckedChange={set("remind")} />
          </>
        ) : null}
      </SettingsList>
    </SectionCard>
  );
}
