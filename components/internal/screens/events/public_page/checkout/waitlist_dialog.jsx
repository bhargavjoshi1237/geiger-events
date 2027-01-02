"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";

import { Field } from "@/components/internal/shared/screen_kit";
import { eventMoney } from "@/lib/events/money";
import { joinWaitlist, placePath } from "@/lib/waitlist/client";
import { joinProblem, waitlistTickets } from "@/lib/waitlist/rules";

import { QtyStepper } from "./qty_stepper";

const NONE = "event";

// Puts a guest on the waitlist of a sold-out ticket, then opens their own page.
export function WaitlistDialog({ open, onClose, event, ticketId, live, accent }) {
  const router = useRouter();
  const tickets = waitlistTickets(event);
  const money = eventMoney(event);
  const [picked, setPicked] = useState(null);
  const [guest, setGuest] = useState({ name: "", email: "", formCode: "" });
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const ticket = tickets.find((t) => t.id === (picked ?? String(ticketId ?? ""))) || tickets[0] || null;
  const quantity = Math.max(ticket?.min || 1, Math.min(qty, ticket?.limit || 1));
  const needsCode = Boolean(event.registrationForm?.needsCode);
  const typed = (key) => (e) => setGuest((g) => ({ ...g, [key]: e.target.value }));

  const join = async (e) => {
    e.preventDefault();
    const request = { ...guest, ticketId: ticket?.id, quantity };
    const problem = joinProblem(event, request) || (needsCode && !guest.formCode.trim() ? "Enter the registration code." : "");
    setError(problem);
    if (problem) return;
    if (!live) {
      toast.message("This is a preview, so nobody was added to the waitlist.");
      onClose();
      return;
    }
    setBusy(true);
    const res = await joinWaitlist({ eventId: event.id, ...request });
    if (res.token) {
      router.push(placePath(event.id, res.token));
      return;
    }
    setBusy(false);
    if (res.already) setSent(true);
    else setError(res.error || "We couldn't add you to the waitlist. Please try again.");
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{sent ? "You're already on the waitlist" : "Join the waitlist"}</DialogTitle>
          <DialogDescription>
            {sent
              ? `We've sent a link to ${guest.email.trim()}. Use it to see your place in line.`
              : "This is sold out right now. If a place opens up, it goes to the people waiting before anyone else. Joining is free."}
          </DialogDescription>
        </DialogHeader>

        {sent ? (
          <Button style={{ backgroundColor: accent.color, color: accent.text }} className="w-full hover:opacity-90" onClick={onClose}>
            Done
          </Button>
        ) : (
          <form onSubmit={join} className="grid gap-4" noValidate>
            {tickets.length > 1 ? (
              <Field label="Ticket">
                <Select value={ticket?.id || NONE} onValueChange={setPicked}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {tickets.map((t) => (
                      <SelectItem key={t.id || NONE} value={t.id || NONE}>
                        {t.name} · {t.price > 0 ? money(t.price) : "Free"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            <Field label="Name">
              <Input autoComplete="name" value={guest.name} onChange={typed("name")} />
            </Field>
            <Field label="Email">
              <Input type="email" autoComplete="email" value={guest.email} onChange={typed("email")} />
            </Field>
            {needsCode ? (
              <Field label="Registration Code">
                <Input autoComplete="off" value={guest.formCode} onChange={typed("formCode")} />
              </Field>
            ) : null}
            {ticket ? (
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm font-medium text-foreground">How many</span>
                <QtyStepper qty={quantity} setQty={setQty} min={ticket.min} max={ticket.limit} accent={accent} />
              </div>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-destructive-text">
                {error}
              </p>
            ) : null}
            <Button type="submit" disabled={busy || !ticket} style={{ backgroundColor: accent.color, color: accent.text }} className="w-full hover:opacity-90 disabled:opacity-60">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Join Waitlist
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
