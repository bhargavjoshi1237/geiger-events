"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";

import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  ToggleGroup,
  ToggleGroupItem,
} from "@geiger/ui";
import { Field } from "@/components/internal/shared/screen_kit";
import { currency } from "@/components/internal/screens/tickets/constants";

import { SEAT_COLORS } from "./colors";

const COPY = {
  level: {
    noun: "Price Level",
    about: "Seats in this level sell the tickets you choose here, instead of their section's ticket.",
    placeholder: "e.g. Gold",
  },
  hold: {
    noun: "Hold",
    about: "A name for seats you keep off sale, so you can see who they're for.",
    placeholder: "e.g. Press",
  },
};

export function Swatch({ color, className = "h-3 w-3" }) {
  return <span aria-hidden="true" className={`${className} shrink-0 rounded-full`} style={{ backgroundColor: color }} />;
}

// Adds or edits a price level or a hold type. `item` without an id is a new one. Mount it with a key per item.
export function KindDialog({ kind, item, tickets = [], onSave, onClose }) {
  const [name, setName] = useState(item.name || "");
  const [color, setColor] = useState(item.color);
  const [ticketIds, setTicketIds] = useState(item.ticketIds || []);
  const known = tickets.map((ticket) => String(ticket.id));
  const [busy, setBusy] = useState(false);
  const copy = COPY[kind];

  const toggleTicket = (id) => setTicketIds((ids) => (ids.includes(id) ? ids.filter((t) => t !== id) : [...ids, id]));

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    const ok = await onSave({ ...item, name: name.trim(), color, ...(kind === "level" ? { ticketIds: known.filter((id) => ticketIds.includes(id)) } : null) });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{item.id ? `Edit ${copy.noun}` : `Add ${copy.noun}`}</DialogTitle>
            <DialogDescription>{copy.about}</DialogDescription>
          </DialogHeader>
          <Field label="Name">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={copy.placeholder} maxLength={40} />
          </Field>
          <Field label="Colour">
            <ToggleGroup type="single" value={color} onValueChange={(next) => next && setColor(next)} className="flex w-full flex-wrap gap-1.5">
              {SEAT_COLORS.map((c) => (
                <ToggleGroupItem
                  key={c.hex}
                  value={c.hex}
                  size="sm"
                  variant="outline"
                  className="gap-1.5 rounded-md! border-l! px-2.5 text-xs text-text-secondary data-[state=on]:text-foreground"
                >
                  <Swatch color={c.hex} />
                  {c.name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
          {kind === "level" ? (
            <Field label="Tickets sold here" hint={tickets.length > 1 ? "With more than one, the buyer picks a ticket for each seat." : undefined}>
              {tickets.length ? (
                <div className="grid gap-1 rounded-lg border border-border p-1.5">
                  {tickets.map((ticket) => {
                    const id = String(ticket.id);
                    return (
                      <label key={id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-surface-active">
                        <Checkbox checked={ticketIds.includes(id)} onCheckedChange={() => toggleTicket(id)} />
                        <span className="min-w-0 flex-1 truncate">{ticket.name || "Untitled ticket"}</span>
                        <span className="text-xs tabular-nums text-text-secondary">{currency(ticket.price)}</span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-text-secondary">Add tickets on the Tickets tab first, then choose them here.</p>
              )}
            </Field>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="bg-primary text-primary-foreground hover:bg-primary/90" disabled={busy || !name.trim()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {item.id ? "Save" : `Add ${copy.noun}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
