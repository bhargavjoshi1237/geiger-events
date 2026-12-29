"use client";

import React, { useState } from "react";

import { SegmentedTabs } from "@/components/internal/shared/screen_kit";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import { BlankForm } from "./blank_form";
import { ReuseForm } from "./reuse_form";

const WAYS = {
  reuse: {
    label: "Past Event",
    description: "Bring back an event you've run before. We move its dates and list everything old for you to check.",
  },
  blank: {
    label: "From Scratch",
    description: "Set the essentials now. Add tickets, the page and settings in the event editor.",
  },
};

// The forms live inside DialogContent, so closing the dialog clears them. `start` opens it on one way, with a past event picked.
export function CreateEventDialog({ open, onOpenChange, start, events, onCreate, onReuse }) {
  // While a draft is being made the dialog stays, so nobody starts a second one.
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => (busy ? undefined : onOpenChange(next))}>
      <DialogContent className="max-w-xl bg-background" showCloseButton={!busy}>
        <CreateEventBody start={start} events={events} busy={busy} setBusy={setBusy} onCreate={onCreate} onReuse={onReuse} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function CreateEventBody({ start, events, busy, setBusy, onCreate, onReuse, onClose }) {
  const ways = events.length ? ["reuse", "blank"] : ["blank"];
  const [way, setWay] = useState(() => (ways.includes(start?.way) ? start.way : "blank"));

  return (
    <>
      <DialogHeader>
        <DialogTitle>Create Event</DialogTitle>
        <DialogDescription>{WAYS[way].description}</DialogDescription>
      </DialogHeader>
      {ways.length > 1 ? (
        <SegmentedTabs tabs={ways.map((value) => ({ value, label: WAYS[value].label }))} value={way} onChange={(next) => (busy ? undefined : setWay(next))} fullWidth />
      ) : null}
      {way === "reuse" ? <ReuseForm events={events} startId={start?.eventId} busy={busy} setBusy={setBusy} onReuse={onReuse} onClose={onClose} /> : null}
      {way === "blank" ? <BlankForm onCreate={onCreate} onClose={onClose} /> : null}
    </>
  );
}
