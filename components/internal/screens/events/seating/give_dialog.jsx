"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@geiger/ui";
import { flagField } from "@/components/internal/shared/flag_field";
import { Field } from "@/components/internal/shared/screen_kit";
import { isEmail } from "@/lib/sourcing/rfp_model";

import { describeChoice } from "./selection";
import { seatsWord } from "./seat_state";

const NONE = "__none__";
// events.give_seats refuses more than this in one order.
const MAX_SEATS = 50;

// Gives free seats to one person as a single order. `leftOut` counts chosen seats somebody already has.
export function GiveDialog({ index, seatIds, leftOut, tickets, busy, onGive, onClose }) {
  const [form, setForm] = useState({ name: "", email: "", ticketId: NONE, note: "" });
  const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));
  const tooMany = seatIds.length > MAX_SEATS;

  const submit = async (e) => {
    e.preventDefault();
    const name = form.name.trim();
    const email = form.email.trim();
    if (!name || busy || tooMany) return;
    if (email && !isEmail(email)) {
      flagField("Email", "That email address doesn't look right.");
      return;
    }
    if (await onGive(seatIds, { name, email, ticketId: form.ticketId === NONE ? null : form.ticketId, note: form.note.trim() })) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Give Away {seatsWord(seatIds.length)}</DialogTitle>
            <DialogDescription>
              {describeChoice(index, new Set(seatIds))}. This makes a free order, and the {seatIds.length === 1 ? "seat comes" : "seats come"} off sale.
              {leftOut ? ` ${seatsWord(leftOut)} you chose ${leftOut === 1 ? "is" : "are"} already taken and left out.` : ""}
            </DialogDescription>
          </DialogHeader>
          {tooMany ? (
            <p role="alert" className="text-sm text-destructive-text">
              You can give away up to {MAX_SEATS} seats at once. Choose fewer.
            </p>
          ) : null}
          <Field label="Name">
            <Input autoFocus value={form.name} onChange={set("name")} placeholder="Who are they for?" />
          </Field>
          <Field label="Email" hint="Optional. Needed to email the ticket.">
            <Input type="email" value={form.email} onChange={set("email")} placeholder="name@example.com" />
          </Field>
          <Field label="Ticket" hint="Optional. Without one, the ticket says Complimentary.">
            <Select value={form.ticketId} onValueChange={(ticketId) => setForm((prev) => ({ ...prev, ticketId }))}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Complimentary</SelectItem>
                {tickets.map((ticket) => (
                  <SelectItem key={ticket.id} value={String(ticket.id)}>
                    {ticket.name || "Untitled ticket"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Note" hint="Optional. For your own records.">
            <Textarea rows={2} value={form.note} onChange={set("note")} placeholder="e.g. Sponsor's guests" />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="bg-primary text-primary-foreground hover:bg-primary/90" disabled={busy || tooMany || !form.name.trim()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Give Away Free
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
