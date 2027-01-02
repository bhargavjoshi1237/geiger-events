"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

import { Button } from "@geiger/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";

const many = (n) => `${n.toLocaleString("en-US")} wristband${n === 1 ? "" : "s"}`;

function Lines({ title, rows, render }) {
  if (!rows.length) return null;
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">{title}</p>
      <ul className="max-h-44 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-surface-card text-sm">
        {rows.map((row) => (
          <li key={row.line} className="flex gap-3 px-3 py-2">
            <span className="shrink-0 tabular-nums text-text-tertiary">Line {row.line}</span>
            <span className="min-w-0 break-words text-text-secondary">{render(row)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// What a wristband file would change, line by line, before any of it is saved. `check` is what checkBadgeFile returned.
export function WristbandFileDialog({ check, bind, onClose, onDone }) {
  const [done, setDone] = useState(null);
  const moved = check?.ready.filter((r) => r.movedFrom) || [];

  const save = async () => {
    let failed = 0;
    for (const [i, row] of check.ready.entries()) {
      setDone(i);
      if (!(await bind(row.person, row.uid))) failed += 1;
    }
    setDone(null);
    const saved = check.ready.length - failed;
    if (failed) toast.error(`${many(saved)} linked, ${failed} couldn't be saved. Check the file again to see which.`);
    else toast.success(`${many(saved)} linked.`);
    onClose();
    onDone();
  };

  return (
    <Dialog open={Boolean(check)} onOpenChange={(open) => !open && done === null && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        {check ? (
          <>
            <DialogHeader>
              <DialogTitle>{check.ready.length ? `${many(check.ready.length)} to link` : check.problems.length ? "Nothing can be linked" : "Everything matches"}</DialogTitle>
              <DialogDescription>
                {check.name}: {check.rows.toLocaleString("en-US")} {check.rows === 1 ? "line" : "lines"}, {check.same.toLocaleString("en-US")} already linked as they should be
                {check.blank ? `, ${check.blank.toLocaleString("en-US")} without a chip ID` : ""}
                {check.problems.length ? `, ${check.problems.length.toLocaleString("en-US")} left out` : ""}.
              </DialogDescription>
            </DialogHeader>
            <Lines title="Left out" rows={check.problems} render={(r) => (r.uid ? `${r.uid}: ${r.reason}.` : `${r.reason}.`)} />
            <Lines title="Taken from another guest" rows={moved} render={(r) => `${r.uid}: from ${r.movedFrom} to ${r.person.name}.`} />
            <DialogFooter>
              <Button variant="ghost" disabled={done !== null} onClick={onClose}>{check.ready.length ? "Cancel" : "Close"}</Button>
              {check.ready.length ? (
                <Button className="bg-primary text-primary-foreground hover:bg-primary/90" disabled={done !== null} onClick={save}>
                  {done !== null ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {done !== null ? `${done + 1} of ${check.ready.length}` : `Link ${many(check.ready.length)}`}
                </Button>
              ) : null}
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export default WristbandFileDialog;
