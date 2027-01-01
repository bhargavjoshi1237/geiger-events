"use client";

import React, { useState } from "react";
import { History, Loader2 } from "lucide-react";

import { LINE, LineIcon, QuietButton } from "./parts";

// The assistant's offer to keep the event as it was at this point. `onKeep(name)` gives back the saved version, or null; `kept` is its number when the assistant saved it.
export function VersionLine({ offer, kept, onKeep }) {
  const [saved, setSaved] = useState(kept ? { number: kept } : null);
  const [busy, setBusy] = useState(false);
  const name = String(offer?.name || "").trim().slice(0, 120);
  const keep = async () => {
    setBusy(true);
    setSaved(await onKeep(name));
    setBusy(false);
  };
  return (
    <section aria-label="Save a version" data-line="" className={LINE}>
      <LineIcon><History className="size-4" aria-hidden="true" /></LineIcon>
      <p title={offer?.reason || undefined} className="min-w-0 flex-1 break-words py-1 text-foreground">{name || "Save a version"}</p>
      {saved ? <span role="status" className="shrink-0 py-1 text-xs leading-5 text-text-secondary">Kept as Version {saved.number}</span> : (
        <QuietButton className="-mr-2 text-foreground" disabled={busy} onClick={keep}>{busy ? <Loader2 className="animate-spin" /> : null}Save Version</QuietButton>
      )}
    </section>
  );
}
