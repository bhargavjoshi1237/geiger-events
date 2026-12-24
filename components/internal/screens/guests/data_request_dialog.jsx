"use client";

import React, { useEffect, useState } from "react";
import { Download, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Field } from "@/components/internal/shared/screen_kit";
import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { Input } from "@geiger/ui/input";
import { downloadFile } from "@/components/internal/screens/registrations/csv";
import { ERASE_BLOCKERS, erasePerson, exportPerson } from "@/lib/supabase/data_requests";

const plural = (n) => `${n.toLocaleString("en-US")} ${n === 1 ? "record" : "records"}`;

// What the project holds about the person who asked, with the one thing to do about it.
export function DataRequestDialog({ request, canErase, onClose, onChanged }) {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const erasure = request.type === "Erasure";

  useEffect(() => {
    let alive = true;
    exportPerson(request.id, { rows: false }).then((res) => {
      if (!alive) return;
      if (res.error) setError(res.error);
      else setSummary(res);
    });
    return () => {
      alive = false;
    };
  }, [request.id]);

  const download = async () => {
    setBusy(true);
    const res = await exportPerson(request.id);
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const content = JSON.stringify({ email: res.email, exportedAt: new Date().toISOString(), data: res.sections.map(({ section, records }) => ({ section, records })) }, null, 2);
    downloadFile(`data-${request.email.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.json`, content, "application/json");
    toast.success("File downloaded. Send it to the person who asked, then mark the request completed.");
    onChanged();
  };

  const erase = async () => {
    setBusy(true);
    const res = await erasePerson(request.id);
    setBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success("Their data is erased and the request is completed.");
    onChanged();
    onClose();
  };

  const kept = summary?.sections.filter((s) => s.keeps) || [];
  const removable = summary?.sections.filter((s) => !s.keeps) || [];

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-lg bg-background">
        <DialogHeader>
          <DialogTitle>{erasure ? "Erase their data" : "Their data"}</DialogTitle>
          <DialogDescription>What this project holds about {request.email}.</DialogDescription>
        </DialogHeader>
        {error ? <p className="text-sm text-text-secondary">{error}</p> : null}
        {!summary && !error ? <div className="flex justify-center py-8"><LogoLoading size={40} /></div> : null}
        {summary ? (
          <div className="grid gap-4">
            {summary.sections.length ? (
              <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                {(erasure ? removable : summary.sections).map((s) => (
                  <li key={s.section} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="text-foreground">{s.section}</span>
                    <span className="text-xs text-text-secondary">{plural(s.count)}{erasure ? (s.deletes ? ", deleted" : ", name and details removed") : ""}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-text-secondary">Nothing is stored under this address.</p>
            )}
            {erasure ? (
              <div className="space-y-2 text-xs text-text-secondary">
                <p>Orders, registrations and sponsorship payments stay as rows without a name, so places, takings and tax records still add up. Their tickets keep working.</p>
                <p>Files and photos they uploaded are deleted within a few minutes.</p>
                {kept.length ? <p>Not erased, so check these yourself. You may need them by law, or owe them money: {kept.map((s) => `${s.section.toLowerCase()} (${s.count})`).join(", ")}.</p> : null}
                <p>Not covered: their own Geiger account, payment records at Stripe, venue contacts, records in an event workspace, and files you exported.</p>
              </div>
            ) : null}
            {erasure && summary.blocker ? <p role="alert" className="text-sm text-foreground">{ERASE_BLOCKERS[summary.blocker]}</p> : null}
            {erasure && !canErase ? <p className="text-sm text-text-secondary">Only people who can manage settings can erase data.</p> : null}
            {erasure && canErase && !summary.blocker ? (
              <Field label="Type ERASE to confirm" hint="This can't be undone.">
                <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
              </Field>
            ) : null}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>Close</Button>
          {summary?.sections.length ? (
            <Button variant={erasure ? "outline" : "default"} disabled={busy} onClick={download}>
              {busy && !erasure ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Download
            </Button>
          ) : null}
          {erasure && canErase ? (
            <Button className="bg-red-500/90 text-white hover:bg-red-500" disabled={busy || !summary || Boolean(summary.blocker) || typed.trim().toUpperCase() !== "ERASE"} onClick={erase}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Erase
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
