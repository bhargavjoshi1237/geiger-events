"use client";

import React, { useState } from "react";

import { EventGate } from "@/components/internal/screens/events/public_page/access/event_gate";
import { SponsorProspectusPage } from "@/components/internal/screens/events/sponsorship/prospectus/prospectus_page";

export default function SponsorClient({ id, initialEvent }) {
  const [event, setEvent] = useState(initialEvent);
  if (event?.locked) return <EventGate id={id} lock={event.locked} onOpen={setEvent} />;
  return <SponsorProspectusPage event={event} />;
}
