"use client";

import { useEffect, useState } from "react";

import { useProject } from "@/context/project-context";
import { eventWhen, eventWhere } from "@/lib/guest_emails/copy";
import { getCampaignSettings } from "@/lib/supabase/campaigns";
import { getPublicProfile } from "@/lib/supabase/discovery";
import { listEvents } from "@/lib/supabase/events";
import { getConnections } from "@/lib/supabase/message_sends";
import { listTags } from "@/lib/supabase/tags";
import { withSettingsDefaults } from "./constants";

// The events row fields the shared date helpers read.
const asRow = (e) => ({ type: e.type, event_date: e.date, event_time: e.time, timezone: e.timezone, venue: e.venue, address: e.address, city: e.city });

export const eventChoice = (e) => ({ id: e.id, name: e.name || "Untitled event", status: e.status, date: e.date, time: e.time, timezone: e.timezone, organizer: e.organizer, when: eventWhen(asRow(e)), where: eventWhere(asRow(e)) });

// How this project signs its messages, which events it has and whether texts can be sent. `failed` when any of it couldn't be read.
export function useMessagingSetup() {
  const { projectId, project } = useProject();
  const [setup, setSetup] = useState({ loading: true, sender: null, texting: null, events: [], tags: [], failed: false });

  useEffect(() => {
    let alive = true;
    Promise.all([getCampaignSettings(projectId), getPublicProfile(projectId), listEvents(projectId), getConnections(projectId), listTags(projectId)]).then(([settings, profile, events, connections, tags]) => {
      if (!alive) return;
      const delivery = withSettingsDefaults(settings?.config, "deliverability");
      const personal = withSettingsDefaults(settings?.config, "personalization");
      const twilio = connections?.twilio;
      setSetup({
        loading: false,
        failed: !settings || !events || !connections,
        sender: settings && {
          name: delivery.fromName || profile?.displayName || project?.name || "",
          footerAddress: delivery.footerAddress,
          unsubscribeText: delivery.unsubscribeText,
          greeting: personal.greeting,
          signOff: personal.signOff,
          fallbackName: personal.fallbackName,
        },
        texting: connections && { connected: Boolean(twilio), ...(twilio?.info || {}) },
        events: (events || []).map(eventChoice),
        tags: (tags || []).map((t) => t.name),
      });
    });
    return () => {
      alive = false;
    };
  }, [projectId, project?.name]);

  return { projectId, ...setup };
}
