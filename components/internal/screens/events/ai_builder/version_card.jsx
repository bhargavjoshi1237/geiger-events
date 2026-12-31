"use client";

import React, { useState } from "react";
import { History, Loader2 } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { CARD } from "./parts";

// The assistant's offer to keep the event as it was at this point. `onKeep(name)` gives back the saved version, or null; `kept` is its number when the assistant saved it.
export function VersionCard({ offer, kept, onKeep }) {
  const [saved, setSaved] = useState(kept ? { number: kept } : null);
  const [busy, setBusy] = useState(false);
  const name = String(offer?.name || "").trim().slice(0, 120);
  const keep = async () => {
    setBusy(true);
    setSaved(await onKeep(name));
    setBusy(false);
  };
  return (
    <section aria-label="Save a version" className={CARD}>
      <div className="flex items-start gap-2.5 p-3">
        <History aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 text-[13px] leading-5">
          <p className="break-words font-medium text-foreground">{name || "Save a version"}</p>
          {offer?.reason ? <p className="mt-0.5 break-words text-text-secondary">{offer.reason}</p> : null}
        </div>
        {saved ? <span role="status" className="shrink-0 text-xs leading-5 text-text-secondary">Kept as Version {saved.number}</span> : (
          <Button size="sm" variant="outline" className="-my-0.5 shrink-0 bg-transparent text-[13px]" disabled={busy} onClick={keep}>{busy ? <Loader2 className="animate-spin" /> : null}Save Version</Button>
        )}
      </div>
    </section>
  );
}
