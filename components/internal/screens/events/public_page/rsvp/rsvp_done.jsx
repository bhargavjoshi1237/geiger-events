"use client";

import React from "react";
import { CalendarCheck, CheckCircle2, CircleHelp, Clock, ListOrdered, Share2, XCircle } from "lucide-react";

import { Badge } from "@geiger/ui/badge";
import { Button } from "@geiger/ui/button";
import { rsvpSettings } from "@/lib/events/rsvp/rules";
import { sharePage } from "@/lib/events/share";
import { buildEventICS, downloadICS, eventCalendarEntry } from "@/lib/portal/calendar";

const SAID = {
  Confirmed: { icon: CheckCircle2, title: "You're going", body: "Your place is confirmed." },
  Maybe: { icon: CircleHelp, title: "You said maybe", body: "This doesn't hold a place. Change your answer when you're sure." },
  Pending: { icon: Clock, title: "Request sent", body: "The organizer approves each guest and will decide on yours." },
  Waitlisted: { icon: ListOrdered, title: "You're on the waitlist", body: "The event is full. If a place opens, it goes to the next person in line." },
  Cancelled: { icon: XCircle, title: "You're not going", body: "Thanks for letting the organizer know." },
};

export const rsvpManageUrl = (eventId, token) => `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/e/${eventId}/rsvp/${token}`;

// What a guest sees once their answer is saved. A form's own confirmation wording shows only for a confirmed place.
export function RsvpDone({ event, result, onClose, showManage = true }) {
  const said = SAID[result.status] || SAID.Confirmed;
  const confirmed = result.status === "Confirmed";
  const own = confirmed ? event.registrationForm?.confirmation || {} : {};
  const Icon = said.icon;
  const entry = eventCalendarEntry(event);
  const coming = confirmed || result.status === "Maybe";
  const position = result.status === "Waitlisted" && result.position ? ` You're number ${result.position}.` : "";
  return (
    <div className="flex flex-col items-center gap-5 py-3 text-center" aria-live="polite">
      <Icon className="h-12 w-12 text-foreground" strokeWidth={1.5} />
      <div className="space-y-1.5">
        <h2 className="text-xl font-semibold text-foreground">{own.title || said.title}</h2>
        <p className="mx-auto max-w-sm whitespace-pre-line text-sm text-text-secondary">{own.body || said.body}{position}</p>
        {result.emails && result.email ? <p className="text-sm text-text-secondary">We&apos;re emailing the details to {result.email}.</p> : null}
        {result.preview ? <Badge variant="neutral">Preview, nothing saved</Badge> : null}
      </div>
      <div className="flex w-full flex-wrap justify-center gap-2">
        {coming && own.showCalendar !== false && buildEventICS(entry) ? (
          <Button variant="outline" onClick={() => downloadICS(entry)}><CalendarCheck className="h-4 w-4" /> Add to calendar</Button>
        ) : null}
        {coming && own.showShare !== false ? (
          <Button variant="outline" onClick={() => sharePage(event.name)}><Share2 className="h-4 w-4" /> Share</Button>
        ) : null}
        {showManage && result.token && rsvpSettings(event).allowChanges !== false ? (
          <Button variant="outline" asChild><a href={rsvpManageUrl(event.id, result.token)}>Change my answer</a></Button>
        ) : null}
        {onClose ? <Button onClick={onClose}>Done</Button> : null}
      </div>
    </div>
  );
}
