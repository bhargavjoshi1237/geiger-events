"use client";

import React, { useState } from "react";
import { ExternalLink, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui/button";
import { isOpen, questionProblems } from "@/lib/community/questions";
import { formatDateTime } from "@/components/internal/screens/campaigns/constants";

// Where a poll or survey stands, with the link guests answer on.
export function OpenBar({ record, commit }) {
  const [busy, setBusy] = useState(false);
  const opened = ["Live", "Open"].includes(record.status);
  const open = isOpen(record);
  const problems = opened ? [] : questionProblems(record);
  const url = `${typeof window === "undefined" ? "" : window.location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ""}/e/ask/${record.id}`;

  const set = async (status, message) => {
    setBusy(true);
    // Opening again after its end needs the end taken off, or it would close straight away.
    const past = record.endsAt && new Date(record.endsAt) <= new Date();
    if (await commit({ status, ...(status !== "Closed" && past ? { endsAt: "" } : {}) })) toast.success(message);
    setBusy(false);
  };
  const copy = () => navigator.clipboard.writeText(url).then(() => toast.success("Link copied."), () => toast.error("Couldn't copy to the clipboard."));

  const say = open
    ? `${record.config.membersOnly ? "Open to signed-in guests it's meant for." : "Open. Anyone with the link can answer, and it shows in the guest portal of the people it's meant for."}${record.endsAt ? ` Closes ${formatDateTime(record.endsAt)}.` : ""}`
    : record.status === "Draft" ? problems[0] || "A draft. Nobody can see it yet." : "Closed. It takes no more answers.";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle px-4 py-3">
      <p className="min-w-0 flex-1 basis-64 text-sm text-text-secondary">{say}</p>
      <div className="flex flex-wrap gap-2">
        {record.status !== "Draft" ? (
          <>
            <Button variant="outline" size="sm" onClick={copy}><Link2 className="h-4 w-4" /> Copy Link</Button>
            <Button variant="outline" size="sm" asChild><a href={url} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /> View</a></Button>
          </>
        ) : null}
        {open ? <Button size="sm" variant="outline" disabled={busy} onClick={() => set("Closed", "Closed.")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Close</Button>
          : <Button size="sm" disabled={busy || problems.length > 0} onClick={() => set(record.module === "poll" ? "Live" : "Open", "Open for answers.")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {record.status === "Draft" ? "Open" : "Open Again"}</Button>}
      </div>
    </div>
  );
}
