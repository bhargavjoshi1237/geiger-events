"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { providerInfo } from "@geiger/pay";
import { Loader2 } from "lucide-react";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";

import { sellingWith } from "@/components/internal/screens/settings/payment_settings/routing_view";
import { SettingRow, SettingsList } from "@/components/internal/shared/screen_kit";
import { getPaymentSettings } from "@/lib/pay/client";
import { takesRsvp } from "@/lib/events/rsvp/rules";
import { updateEventMeta } from "@/lib/supabase/events";
import { MAX_HOLD_DAYS, waitlistRules } from "@/lib/waitlist/rules";

function NumberBox({ label, value, onChange, min = 1, max, unit }) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
        className="w-20 tabular-nums"
      />
      <span className="text-xs text-text-secondary">{unit}</span>
    </div>
  );
}

// { ready, paypal }: whether money can be held at all, and whether PayPal is one of the ways. Null while it's being checked.
function useHolds(projectId, wanted) {
  const [holds, setHolds] = useState(null);
  useEffect(() => {
    if (!wanted) return undefined;
    let alive = true;
    getPaymentSettings(projectId).then((res) => {
      if (!alive) return;
      const { cards, paypal } = sellingWith(res || {});
      setHolds({ ready: Boolean(res?.demoMode || cards || paypal), paypal: paypal && !res.demoMode });
    });
    return () => {
      alive = false;
    };
  }, [projectId, wanted]);
  return holds;
}

// What happens when a place opens up: card holds and automatic promotion for one event's waitlist.
export function WaitlistRulesDialog({ event, open, onOpenChange, onSaved }) {
  const [rules, setRules] = useState(() => waitlistRules(event));
  const [saving, setSaving] = useState(false);
  const set = (key) => (value) => setRules((r) => ({ ...r, [key]: value }));
  const paid = (event?.tickets || []).some((t) => Number(t.price) > 0);
  const rsvp = takesRsvp(event);
  // Without the email a guest can't know there's anything to claim, so they get the place straight away.
  const claims = paid || (rsvp && rules.notify);
  const holds = useHolds(event?.projectId, paid);

  const save = async () => {
    // Empty or out-of-range numbers fall back to what the server would use.
    const next = waitlistRules({ ...event, waitlistRules: rules });
    setSaving(true);
    const saved = await updateEventMeta(event.id, { waitlistRules: next });
    setSaving(false);
    if (!saved) {
      toast.error("Couldn't save the waitlist rules. Please try again.");
      return;
    }
    toast.success("Waitlist rules saved.");
    onSaved(event.id, next);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto bg-background">
        <DialogHeader>
          <DialogTitle>Waitlist rules</DialogTitle>
          <DialogDescription>
            What happens when a place opens up at <span className="font-medium text-foreground">{event?.name}</span>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {paid ? (
            <SettingsList>
              <SettingRow
                title="Card holds"
                description={
                  holds?.ready === false
                    ? "Connect a payment account under Tickets, Payments & Methods to use this."
                    : "People near the front can put the ticket price on hold on their card. When a place opens up, the first one is charged and gets their tickets right away."
                }
                checked={rules.cardHolds}
                disabled={!holds?.ready && !rules.cardHolds}
                onCheckedChange={set("cardHolds")}
              />
              {rules.cardHolds ? (
                <SettingRow
                  title="Who can hold a card"
                  description="Counted from the front of the line. It moves up as people leave."
                  control={<NumberBox label="Who can hold a card" value={rules.holdFirst} onChange={set("holdFirst")} unit="first in line" />}
                />
              ) : null}
              {rules.cardHolds ? (
                <SettingRow
                  title="Release the hold after"
                  description={`If no place opens up, the card is let go and the guest isn't charged. ${MAX_HOLD_DAYS} days at most${holds?.paypal ? `, or ${providerInfo("paypal").holdDays} for PayPal and Venmo` : ""}.`}
                  control={<NumberBox label="Release the hold after" value={rules.holdDays} onChange={set("holdDays")} max={MAX_HOLD_DAYS} unit="days" />}
                />
              ) : null}
            </SettingsList>
          ) : null}

          <SettingsList>
            <SettingRow
              title="Auto-promote"
              description={
                paid
                  ? "Offer each place that opens up to the next person in line. People with a card on hold always go first. Free tickets are booked for them."
                  : claims
                    ? "Offer each place that opens up to the next person in line."
                    : "Book each place that opens up for the next person in line."
              }
              checked={rules.autoPromote}
              onCheckedChange={set("autoPromote")}
            />
            {claims ? (
              <SettingRow
                title="Time to claim"
                description={`How long an offered place is kept before it goes to the next person.${rsvp ? " 0 gives it to them without asking." : ""}`}
                control={<NumberBox label="Time to claim" value={rules.claimWindowHours} onChange={set("claimWindowHours")} min={rsvp ? 0 : 1} max={720} unit="hours" />}
              />
            ) : null}
            <SettingRow
              title="Email people you promote"
              description={`Tells them a place opened up and how to claim it.${rsvp ? " Without it, they get the place straight away and aren't told." : ""}`}
              checked={rules.notify}
              onCheckedChange={set("notify")}
            />
          </SettingsList>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button className="bg-primary text-primary-foreground hover:bg-primary/90" disabled={saving} onClick={save}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save Rules
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
