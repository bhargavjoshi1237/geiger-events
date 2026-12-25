"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui/button";
import { portalPostJson } from "@/lib/portal/portal_fetch";
import { fmtDate } from "./portal_kit";

// Tickets other people want to hand to this member.
export function TicketOffers({ offers, onChanged }) {
  const [busy, setBusy] = useState("");
  if (!offers?.length) return null;

  const answer = async (offer, accept) => {
    setBusy(`${offer.id}:${accept}`);
    const { ok, data } = await portalPostJson("/api/portal/transfer/answer", { id: offer.id, accept });
    // The list reloads either way: a refusal usually means the offer has just ended.
    await onChanged?.();
    setBusy("");
    if (!ok) toast.error(data.error || "Something went wrong. Please try again.");
    else if (!accept) toast.success("Declined. The ticket stays with them.");
    else toast.success(data.status === "Pending" ? "Accepted. The organiser has to approve it now." : "The ticket is yours.");
  };

  return (
    <section aria-label="Tickets offered to you" className="space-y-3">
      {offers.map((o) => (
        <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-card p-4">
          <div className="min-w-0 flex-1 basis-56">
            <p className="break-words text-sm font-medium text-foreground">{o.from} is sending you a ticket</p>
            <p className="mt-0.5 break-words text-xs text-text-secondary">
              {[o.eventName, o.quantity > 1 ? `${o.quantity} × ${o.ticket}` : o.ticket, o.eventDate ? fmtDate(o.eventDate) : ""].filter(Boolean).join(" · ")}
            </p>
            <p className="mt-0.5 text-xs text-text-secondary">{o.status === "Pending" ? "You accepted. The organiser has to approve it now." : `Accept it by ${fmtDate(o.expiresAt)}.`}</p>
          </div>
          {o.status === "Offered" ? (
            <div className="flex shrink-0 gap-2">
              <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => answer(o, false)}>
                {busy === `${o.id}:false` ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Decline
              </Button>
              <Button type="button" size="sm" disabled={Boolean(busy)} onClick={() => answer(o, true)}>
                {busy === `${o.id}:true` ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Accept
              </Button>
            </div>
          ) : null}
        </div>
      ))}
    </section>
  );
}
