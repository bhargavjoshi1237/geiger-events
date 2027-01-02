"use client";

import React, { useState } from "react";
import { Globe, Store } from "lucide-react";

import { Input } from "@geiger/ui";
import { Field, SettingRow, SettingsList } from "@/components/internal/shared/screen_kit";
import { DEFAULT_EXPO_PAGE } from "@/lib/conference/stands";
import { useEventConfig } from "@/lib/events/use-event-config";
import { EventPageDialog, PageLinks } from "../event_page_dialog";

function PageSettings({ event, onPatch }) {
  const [saved, , save, saving] = useEventConfig(event, "expoPage", DEFAULT_EXPO_PAGE, onPatch);
  const page = { ...DEFAULT_EXPO_PAGE, ...saved };
  const [label, setLabel] = useState(page.buttonLabel);
  return (
    <div className="space-y-4">
      <SettingsList>
        <SettingRow icon={Globe} title="Publish the page" description="Adds a button to the event page. It lists confirmed sponsors, exhibitors with a booth and live sponsor rooms." checked={page.published} disabled={saving} onCheckedChange={(published) => save({ ...page, published })} />
      </SettingsList>
      <Field label="Button text" htmlFor="expo-label"><Input id="expo-label" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} onBlur={() => label.trim() !== page.buttonLabel && save({ ...page, buttonLabel: label.trim() })} placeholder="Sponsors & Expo" /></Field>
      <PageLinks event={event} path="expo" live={page.published} />
    </div>
  );
}

// Publishes an event's sponsors and expo page. Sits on Sponsors, Sponsor Rooms and Expo Booths, which all feed it.
export function ExpoPageButton() {
  return <EventPageDialog icon={Store} label="Event page" title="Sponsors and expo page" description="A page guests open from the event to see who sponsors it and who has a stand." Settings={PageSettings} />;
}
