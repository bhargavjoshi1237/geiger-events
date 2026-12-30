"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";

import { Field } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { Input } from "@geiger/ui/input";
import { useLast } from "./use_last";

function NameForm({ name: start = "", hint, action, onSubmit, onClose }) {
  const [name, setName] = useState(start);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const done = await onSubmit(name.trim());
    setBusy(false);
    if (done) onClose();
  };
  return (
    <form onSubmit={submit} className="grid gap-5">
      <Field label="Version name" hint={hint} htmlFor="version-name">
        <Input id="version-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Summer prices" autoFocus />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{action}</Button>
      </DialogFooter>
    </form>
  );
}

// Asks for a version's name while there is an `ask`: { title, description, action, name }. `onSubmit(name)` resolves true once it is saved, and only then the dialog closes.
export function NameDialog({ ask, hint, onSubmit, onClose }) {
  const shown = useLast(ask);
  return (
    <Dialog open={Boolean(ask)} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{shown?.title}</DialogTitle>
          <DialogDescription>{shown?.description}</DialogDescription>
        </DialogHeader>
        <NameForm name={shown?.name} action={shown?.action} hint={hint} onSubmit={onSubmit} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}
