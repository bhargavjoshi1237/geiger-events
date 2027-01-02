"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { CalendarClock, ChevronDown, History, Loader2 } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@geiger/ui/dropdown-menu";
import { EVENT_ACCESS_HINT } from "@/lib/events/use-event-access";
import { saveVersion } from "@/lib/supabase/event_versions";
import { NameDialog } from "./name_dialog";
import { useVersionView } from "./use_version_view";
import { versionsChanged } from "./use_versions";

const ASK = {
  save: { title: "Save as Version", description: "Keeps the event with your unsaved changes as a version. The live event stays as it is.", action: "Save Version" },
  schedule: { title: "Schedule Changes", description: "Keeps your unsaved changes as a version first, then you pick when it goes live.", action: "Continue" },
};

// Save Changes, with the ways to save that leave the live event alone.
// `pending()` gives what is typed but not saved, and `onPutAside()` takes that off the form once a version holds it. It answers true when something had to stay.
export function SaveActions({ event, canEdit = true, unsaved, saving, onSave, pending, onPutAside, onReload, onNavigate }) {
  const [asking, setAsking] = useState(null);
  const finish = () => {
    versionsChanged();
    onNavigate("versions");
  };
  const { show, view } = useVersionView({ event, unsaved, aboutOf: () => "Saved without going live", onLive: (saved) => { onReload(saved); finish(); }, onScheduled: finish, onClosed: finish });

  const keep = async (name) => {
    const saved = await saveVersion(event.id, { name, ...pending() });
    if (!saved?.id) {
      toast.error(saved?.absent ? "Versions aren't available yet." : "Couldn't save the version. Your changes are still here, so try again.");
      return false;
    }
    const left = onPutAside();
    toast.success(`Kept as Version ${saved.number}. The live event hasn't changed.`, left ? { description: "Status, visibility and listing aren't part of a version, so those changes are still unsaved." } : undefined);
    if (asking === "schedule") show({ id: saved.id, number: saved.number, name }, { scheduling: true });
    else finish();
    return true;
  };

  return (
    <>
      <div className="flex">
        <Button className="rounded-r-none bg-primary text-primary-foreground hover:bg-primary/90" disabled={saving || !canEdit} title={canEdit ? undefined : EVENT_ACCESS_HINT.edit} onClick={onSave}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Save Changes
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" className="w-8 rounded-l-none border-l border-primary-foreground/20 bg-primary text-primary-foreground hover:bg-primary/90" disabled={saving || !canEdit} aria-label="More ways to save">
              <ChevronDown className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onSelect={() => setAsking("save")}><History className="h-4 w-4" />Save as Version</DropdownMenuItem>
            <DropdownMenuItem disabled={!unsaved} onSelect={() => setAsking("schedule")}><CalendarClock className="h-4 w-4" />Schedule Changes</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <NameDialog ask={ASK[asking]} hint="Optional. It gets a number either way." onSubmit={keep} onClose={() => setAsking(null)} />
      {view}
    </>
  );
}
