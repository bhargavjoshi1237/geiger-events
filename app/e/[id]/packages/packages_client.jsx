"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CalendarX2, ArrowLeft } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { PackagesPublicPage } from "@/components/internal/screens/events/packages_page/packages_public_page";
import { EventGate } from "@/components/internal/screens/events/public_page/access/event_gate";
import { paymentInAddress } from "@/components/internal/screens/events/public_page/checkout/payment_address";
import { TicketCheckout } from "@/components/internal/screens/events/public_page/checkout/ticket_checkout";
import { useWaitingRoom } from "@/components/internal/screens/events/public_page/waiting/use_waiting_room";
import { WaitingRoomDialog } from "@/components/internal/screens/events/public_page/waiting/waiting_room_dialog";
import { usePageTheme } from "@/components/internal/screens/events/public_page/use_page_theme";
import {
  normalizePackagesPage,
  packageAsTicket,
} from "@/lib/events/packages";

export default function PackagesClient({ id, initialEvent }) {
  const [event, setEvent] = useState(initialEvent);
  const [buying, setBuying] = useState(null);

  const { accent } = usePageTheme({
    design: event?.packagesDesign,
    live: true,
  });

  const line = useWaitingRoom({ event, live: true });

  const page = normalizePackagesPage(event?.packagesPage);

  if (event?.locked) return <EventGate id={id} lock={event.locked} onOpen={setEvent} />;

  if (!event || !page.enabled) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-background px-6 text-center text-foreground">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-surface-subtle text-text-secondary">
          <CalendarX2 className="h-7 w-7" />
        </div>
        <div className="space-y-1">
          <h1 className="text-lg font-semibold text-foreground">
            Packages aren&apos;t available
          </h1>
          <p className="max-w-sm text-sm text-text-secondary">
            This event has no packages page, or it hasn&apos;t been published yet.
          </p>
        </div>
        {event ? (
          <Button
            asChild
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
          >
            <Link href={`/e/${id}`}>
              <ArrowLeft className="h-4 w-4" /> Back To The Event
            </Link>
          </Button>
        ) : null}
      </div>
    );
  }

  // An earlier payment that isn't settled is checked first: reloading opens the event page, which does that.
  const buy = (pack) => (paymentInAddress() ? window.location.reload() : line.run(() => setBuying(pack)));

  return (
    <>
      <PackagesPublicPage event={event} live onBuy={buy} />
      <WaitingRoomDialog event={event} line={line} accent={accent} />

      {buying ? (
        <TicketCheckout
          open
          onClose={() => setBuying(null)}
          event={event}
          ticket={packageAsTicket(buying)}
          remaining={buying.stock}
          live
          accent={accent}
          turn={line.turn}
          onTurnEnd={() => {
            setBuying(null);
            line.ranOut();
          }}
          onPurchased={line.finish}
        />
      ) : null}
    </>
  );
}
