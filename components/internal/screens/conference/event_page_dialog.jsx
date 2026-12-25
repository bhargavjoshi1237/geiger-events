"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, ExternalLink } from "lucide-react";

import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, LogoLoading, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui";
import { useProject } from "@/context/project-context";
import { publicEventUrl } from "@/lib/events/public_url";
import { listEvents } from "@/lib/supabase/events";

const outline = "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground";

export function PageLinks({ event, path, live }) {
  const url = `${publicEventUrl(event.id)}/${path}`;
  const copy = () => navigator.clipboard.writeText(url).then(() => toast.success("Link copied."), () => toast.error("Couldn't copy the link."));
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="outline" className={outline}><a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> {live ? "Open" : "Preview"}</a></Button>
      {live ? <Button variant="outline" className={outline} onClick={copy}><Copy className="h-4 w-4" /> Copy link</Button> : null}
    </div>
  );
}

// A header button that opens one event's settings for a public page. `Settings` gets { event, onPatch }.
export function EventPageDialog({ icon: Icon, label, title, description, Settings }) {
  const { projectId } = useProject();
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState(null);
  const [eventId, setEventId] = useState("");
  useEffect(() => {
    if (!open || !projectId) return undefined;
    let alive = true;
    listEvents(projectId).then((rows) => {
      if (!alive) return;
      setEvents(rows || []);
      setEventId((id) => id || rows?.[0]?.id || "");
    });
    return () => {
      alive = false;
    };
  }, [open, projectId]);
  const event = (events || []).find((e) => e.id === eventId);
  return (
    <>
      <Button variant="outline" className={outline} onClick={() => setOpen(true)}><Icon className="h-4 w-4" /> {label}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {!events ? <div className="flex justify-center py-8"><LogoLoading size={40} label="Loading events" /></div> : !event ? <p className="text-sm text-text-secondary">Create an event first.</p> : (
            <div className="space-y-4">
              <Select value={eventId} onValueChange={setEventId}>
                <SelectTrigger aria-label="Event"><SelectValue /></SelectTrigger>
                <SelectContent>{events.map((e) => <SelectItem key={e.id} value={e.id}>{e.name || "Untitled event"}</SelectItem>)}</SelectContent>
              </Select>
              <Settings key={event.id} event={event} onPatch={(patch) => setEvents((list) => list.map((e) => (e.id === event.id ? { ...e, ...patch } : e)))} />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
