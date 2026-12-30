"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { LogoLoading } from "@geiger/ui";
import { LoadError } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { differences } from "@/lib/events/versions/differences";
import { titleOf } from "@/lib/events/versions/words";
import { getVersion, makeVersionLive, scheduleVersion } from "@/lib/supabase/event_versions";
import { ChangesList } from "./changes_list";
import { ScheduleForm } from "./schedule_form";
import { useLast } from "./use_last";

const GONE = "This version was deleted.";
// On a draft nothing is live yet, so there it only replaces what the draft holds.
export const liveLabel = (event) => (event.status === "Draft" ? "Use Version" : "Make Live");

// Settings the event had and this version doesn't have to go from the open editor too.
export function savedOver(live, event) {
  return { ...Object.fromEntries(Object.keys(live.metadata).filter((key) => !(key in event)).map((key) => [key, undefined])), ...event };
}

function VersionBody({ version, event, unsaved, scheduling, onScheduling, onPreview, onLive, onScheduled, onClose }) {
  // null while loading, { failed }, or what the database says about this version.
  const [detail, setDetail] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const title = titleOf(version);

  const load = useCallback(() => getVersion(version.id).then((found) => setDetail(found?.next ? found : { failed: !found, gone: Boolean(found?.missing) })), [version.id]);
  useEffect(() => {
    load();
  }, [load]);
  const changes = useMemo(() => (detail?.next ? differences(detail.live, detail.next) : []), [detail]);

  // Says why it didn't happen. When the event changed meanwhile, the list is read again so nobody goes ahead on old information.
  const explain = async (result, failed) => {
    if (result?.conflict) {
      await load();
      setNote("The event changed while this was open. This is what is different now.");
    } else setNote(result?.refused || (result?.missing ? GONE : failed));
  };

  const goLive = async () => {
    setBusy(true);
    setNote("");
    const done = await makeVersionLive(version.id, detail.mark);
    if (done?.event) {
      toast.success(event.status === "Draft" ? `${title} is on your draft now.` : `${title} is live.`);
      onLive(savedOver(detail.live, done.event));
      return;
    }
    await explain(done, "Couldn't make this version live. Try again.");
    setBusy(false);
  };

  const schedule = async (times) => {
    setNote("");
    const done = await scheduleVersion(version.id, detail.mark, times);
    if (done?.id) {
      toast.success(`${title} is scheduled.`);
      onScheduled();
    } else await explain(done, "Couldn't schedule this version. Try again.");
  };

  if (!detail) return <div className="flex min-h-48 items-center justify-center"><LogoLoading size={40} /></div>;
  if (!detail.next) {
    return detail.gone ? <p className="text-sm text-text-secondary">{GONE}</p> : <LoadError what="this version" onRetry={() => { setDetail(null); load(); }} />;
  }

  const same = !changes.length;
  const problem = note || detail.blocked;
  return (
    <div className="grid min-w-0 gap-4">
      {problem ? <p role="alert" className="text-sm text-destructive-text">{problem}</p> : null}
      {same ? (
        <p className="text-sm text-text-secondary">This is the same as the event is now.</p>
      ) : (
        <div className="min-w-0">
          <p className="mb-1 text-sm font-medium text-foreground">What changes on the event</p>
          <div className="scrollbar-subtle max-h-[38dvh] overflow-y-auto overscroll-contain"><ChangesList changes={changes} /></div>
        </div>
      )}
      {scheduling ? (
        <ScheduleForm timezone={event.timezone} disabled={same || Boolean(detail.blocked)} onSubmit={schedule} onBack={() => onScheduling(false)} />
      ) : (
        <>
          <p className="text-xs text-text-secondary">
            {unsaved ? "You have unsaved changes on this event. Using this version discards them. " : ""}
            {event.status === "Draft" ? "The event stays a draft until you publish it. " : ""}
            Sales, status, visibility, seating, booths and sponsor deals stay as they are.
          </p>
          <DialogFooter>
            <Button variant="ghost" className="sm:mr-auto" onClick={() => onPreview(detail)}>Preview Page</Button>
            {same ? <Button variant="outline" onClick={onClose}>Close</Button> : (
              <>
                <Button variant="outline" disabled={busy || Boolean(detail.blocked)} onClick={() => { setNote(""); onScheduling(true); }}>Schedule</Button>
                <Button disabled={busy || Boolean(detail.blocked)} onClick={goLive}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{liveLabel(event)}</Button>
              </>
            )}
          </DialogFooter>
        </>
      )}
    </div>
  );
}

// One version: what it would change on the event, and making it live now or at a set time.
export function VersionDialog({ open, aboutOf, onClose, ...body }) {
  const shown = useLast(open);
  return (
    <Dialog open={Boolean(open)} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-xl">
        {shown ? (
          <>
            <DialogHeader className="min-w-0 pr-6">
              <DialogTitle className="break-words">{shown.scheduling ? `Schedule ${titleOf(shown.version)}` : titleOf(shown.version)}</DialogTitle>
              <DialogDescription>{aboutOf(shown.version)}</DialogDescription>
            </DialogHeader>
            <VersionBody key={shown.version.id} version={shown.version} scheduling={shown.scheduling} onClose={onClose} {...body} />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
