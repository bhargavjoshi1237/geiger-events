"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { LogoLoading } from "@geiger/ui";
import { Field, LoadError } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { publishList } from "@/lib/ai_builder/publish_list";
import { blocksPublishing, confirmFacts, isConfirmed, openItems, syncCheck } from "@/lib/events/draft_check";
import { eventWith } from "@/lib/events/versions/preview";
import { isKept, titleOf, when } from "@/lib/events/versions/words";
import { getVersion, listVersions, makeVersionLive } from "@/lib/supabase/event_versions";
import { updateDraftCheck } from "@/lib/supabase/events";
import { KeyFacts } from "../draft_check/key_facts";
import { savedOver } from "../versions/version_dialog";

const NOW = "now";
const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const things = (count) => `${count} ${count === 1 ? "thing" : "things"}`;

function PublishBody({ event, onReload, onCommit, onCheck, onVersions, onDone, onClose }) {
  const [versions, setVersions] = useState([]);
  const [picked, setPicked] = useState(NOW);
  // What the database says about the picked version: null while loading, { failed }, or { live, next, mark, blocked }.
  const [detail, setDetail] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    listVersions(event.id).then((found) => {
      if (alive) setVersions((found?.versions || []).filter((version) => isKept(version) && version.mark !== found.mark));
    });
    return () => {
      alive = false;
    };
  }, [event.id]);

  const read = async (id) => {
    setDetail(null);
    const found = await getVersion(id);
    setDetail(found?.next ? found : { failed: true });
  };
  const pick = (id) => {
    setPicked(id);
    setNote("");
    if (id !== NOW) read(id);
  };

  const version = versions.find((item) => item.id === picked);
  // The event as it will be published.
  const page = !version ? event : detail?.next ? eventWith(event, detail.live, detail.next) : null;
  const check = page && event.draftCheck ? syncCheck(event.draftCheck, page) : null;
  const open = openItems(check).length;
  const missing = page ? publishList({ ...page, draftCheck: null }).filter((item) => !item.done).map((item) => item.label.toLowerCase()) : [];
  const problem = note || (version && detail?.blocked) || "";

  // Only what was on screen counts as confirmed, so a value someone else just changed asks for another look.
  const confirm = async () => {
    const seen = confirmFacts(check, page);
    const saved = await updateDraftCheck(event.id, (now) => ({ draftCheck: isConfirmed(seen, now) ? confirmFacts(now.draftCheck, now) : now.draftCheck }));
    if (!saved) return { problem: "Couldn't save that you checked these. Try again." };
    onReload(saved);
    if (!blocksPublishing(saved.draftCheck, saved)) return { saved };
    const left = openItems(saved.draftCheck).length;
    return { problem: left ? `${things(left)} left to check before you can publish.` : "These details changed while this was open. Read them once more." };
  };

  const publish = async () => {
    setBusy(true);
    setNote("");
    const stop = (text) => {
      setNote(text);
      setBusy(false);
    };
    let now = {};
    if (version) {
      const done = await makeVersionLive(version.id, detail.mark);
      if (done?.conflict) {
        await read(version.id);
        return stop("The event changed while this was open. Read the details once more.");
      }
      if (!done?.event) return stop(done?.refused || (done?.missing ? "This version was deleted." : "Couldn't use this version. Try again."));
      now = savedOver(detail.live, done.event);
      onReload(now);
      setPicked(NOW);
    }
    if (check) {
      const confirmed = await confirm();
      if (confirmed.problem) return stop(confirmed.problem);
      now = { ...now, ...confirmed.saved };
    }
    if (!(await onCommit({ ...now, status: "On Sale" }))) return stop("Couldn't publish the event. Try again.");
    toast.success(version ? `${titleOf(version)} is live.` : "Your event is live.");
    return onDone();
  };

  return (
    <div className="grid min-w-0 gap-4">
      <Field label="Version" hint={versions.length ? "" : "Versions you save show up here too."}>
        <Select value={picked} onValueChange={pick} disabled={busy}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NOW}>The event as it is now</SelectItem>
            {versions.map((item) => <SelectItem key={item.id} value={item.id}>{[titleOf(item), when(item.updatedAt, here(), { zone: false })].join(" · ")}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      {page ? (
        <div className="scrollbar-subtle max-h-[42dvh] overflow-y-auto overscroll-contain rounded-xl border border-border px-4"><KeyFacts event={page} /></div>
      ) : detail?.failed ? <LoadError what="this version" onRetry={() => read(picked)} /> : (
        <div className="flex min-h-48 items-center justify-center"><LogoLoading size={40} /></div>
      )}
      {missing.length ? <p className="text-sm text-text-secondary">Still missing: {missing.join(", ")}. You can add that later.</p> : null}
      {version && page ? <p className="text-sm text-text-secondary">This version takes the place of what is on the draft now. The draft is kept in Event Versions.</p> : null}
      {open ? <p className="text-sm text-text-secondary">{things(open)} left to check before you can publish.</p> : null}
      {problem ? <p role="alert" className="text-sm text-destructive-text">{problem}</p> : null}
      <DialogFooter>
        <Button variant="ghost" className="sm:mr-auto" disabled={busy} onClick={onVersions}>See All Versions</Button>
        <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
        {open ? <Button onClick={onCheck}>Check Them</Button> : (
          <Button disabled={busy || !page || Boolean(version && detail?.blocked)} onClick={publish}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Publish</Button>
        )}
      </DialogFooter>
    </div>
  );
}

// The last look before a draft goes live: which version, and what buyers will read.
export function PublishDialog({ open, onClose, ...body }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="min-w-0 pr-6">
          <DialogTitle>Publish Event</DialogTitle>
          <DialogDescription>Read this once more. People can open the page and get tickets as soon as you publish.</DialogDescription>
        </DialogHeader>
        <PublishBody onClose={onClose} {...body} />
      </DialogContent>
    </Dialog>
  );
}
