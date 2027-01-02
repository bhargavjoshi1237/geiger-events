"use client";

import React from "react";
import { ArrowLeftRight, Gift, Loader2, Mail, Minus, Plus, Receipt } from "lucide-react";

import { Button } from "@geiger/ui";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@geiger/ui/sheet";
import { StatusPill } from "@/components/internal/shared/screen_kit";
import { orderRef } from "@/components/internal/screens/orders/constants";
import { currency } from "@/components/internal/screens/tickets/constants";
import { isRestricted } from "@/lib/seating/seat_rules";

import { ownNote } from "../seat_words";
import { emailOf, isFree, personOf } from "./seat_state";
import { seatName } from "./selection";

const STATUS_MAP = {
  open: { label: "Open", variant: "neutral", dot: false },
  house: { label: "House seat", variant: "neutral", dot: false },
  held: { label: "Held", variant: "neutral", dot: false },
  sold: { label: "Sold", variant: "success", dot: false },
  given: { label: "Given away", variant: "info", dot: false },
  checkout: { label: "In a checkout", variant: "warning", dot: false },
};

const outline = "w-full justify-start border-border bg-transparent text-foreground hover:bg-surface-active";

function DetailRow({ label, value }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <dt className="shrink-0 text-text-secondary">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium text-foreground">{value}</dd>
    </div>
  );
}

// What the chair itself is like, whoever has it.
function ChairRows({ seat }) {
  const note = ownNote(seat);
  return (
    <>
      {isRestricted(seat) ? <DetailRow label="View" value="Restricted" /> : null}
      {note ? <DetailRow label="Seat note" value={note} /> : null}
    </>
  );
}

function TakenBody({ seat, assignment, given, ticketName, opening, sending, working, onOpenOrder, onMove, onEmail }) {
  const { order, orderId } = assignment;
  const email = emailOf(assignment);
  return (
    <>
      <dl className="divide-y divide-border">
        <DetailRow label="Name" value={assignment.attendeeName || order?.name || "No name"} />
        <DetailRow label="Email" value={email || "No email address"} />
        <DetailRow label="Ticket" value={ticketName || order?.ticket || "No ticket"} />
        <DetailRow label="Price" value={given || !assignment.price ? "Free" : currency(assignment.price)} />
        {orderId ? <DetailRow label="Order" value={`${orderRef(orderId)}${order?.quantity > 1 ? ` · ${order.quantity} tickets` : ""}`} /> : null}
        {assignment.note ? <DetailRow label="Note" value={assignment.note} /> : null}
        <ChairRows seat={seat} />
      </dl>
      <div className="grid gap-2">
        {orderId ? (
          <Button variant="outline" className={outline} disabled={opening} onClick={onOpenOrder}>
            {opening ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />} Open Order
          </Button>
        ) : null}
        <Button variant="outline" className={outline} disabled={working} onClick={onMove}>
          <ArrowLeftRight className="h-4 w-4" /> Move To Another Seat
        </Button>
        {orderId ? (
          <Button variant="outline" className={outline} disabled={working || sending || !email} onClick={onEmail}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} Send Ticket Email
          </Button>
        ) : null}
      </div>
    </>
  );
}

function FreeBody({ seat, status, hold, sells, isChosen, othersChosen, working, onGive, onGiveChosen, onToggle }) {
  return (
    <>
      <dl className="divide-y divide-border">
        <DetailRow label="Sells" value={sells} />
        {status === "held" ? <DetailRow label="Hold" value={hold?.name || "Plain hold"} /> : null}
        {status === "house" ? <DetailRow label="House seat" value="Not sold to the public" /> : null}
        <ChairRows seat={seat} />
      </dl>
      <div className="grid gap-2">
        <Button variant="outline" className={outline} disabled={working} onClick={onGive}>
          <Gift className="h-4 w-4" /> Give Away Free
        </Button>
        {othersChosen ? (
          <Button variant="outline" className={outline} disabled={working} onClick={onGiveChosen}>
            <Gift className="h-4 w-4" /> Give Away With {othersChosen} Already Chosen
          </Button>
        ) : null}
        <Button variant="outline" className={outline} onClick={onToggle}>
          {isChosen ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />} {isChosen ? "Take Out Of Choice" : "Add To Choice"}
        </Button>
      </div>
    </>
  );
}

// Who has a seat and what can be done with it.
export function SeatSheet({ seat, index, facts, ticketNames, sellsText, chosen, chosenFree, opening, sending, working, onClose, onOpenOrder, onMove, onEmail, onGive, onGiveChosen, onToggle }) {
  const status = facts.statusOf(seat);
  const assignment = facts.assignmentOf(seat);
  const taken = status === "sold" || status === "given";
  const isChosen = chosen.has(seat?.id);

  return (
    <Sheet open={Boolean(seat)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto p-0 sm:max-w-md">
        {seat ? (
          <>
            <SheetHeader className="border-b border-border p-5 pr-12">
              <div className="flex flex-wrap items-center gap-2">
                <SheetTitle className="text-base">{seatName(index, seat)}</SheetTitle>
                <StatusPill status={status} map={STATUS_MAP} />
              </div>
              <SheetDescription>
                {taken ? personOf(assignment) : `${index.sectionById.get(seat.sectionId)?.name || "Section"}, row ${seat.rowLabel}, seat ${seat.seatLabel}`}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-5 p-5">
              {taken ? (
                <TakenBody
                  seat={seat}
                  assignment={assignment}
                  given={status === "given"}
                  ticketName={ticketNames.get(String(assignment.ticketId))}
                  opening={opening}
                  sending={sending}
                  working={working}
                  onOpenOrder={() => onOpenOrder(assignment.orderId)}
                  onMove={() => onMove(seat, assignment)}
                  onEmail={() => onEmail(assignment.orderId)}
                />
              ) : null}
              {isFree(status) ? (
                <FreeBody
                  seat={seat}
                  status={status}
                  hold={facts.holdOf(seat)}
                  sells={sellsText(seat)}
                  isChosen={isChosen}
                  othersChosen={chosenFree - (isChosen ? 1 : 0)}
                  working={working}
                  onGive={() => onGive(seat)}
                  onGiveChosen={() => onGiveChosen(seat)}
                  onToggle={() => onToggle(seat)}
                />
              ) : null}
              {status === "checkout" ? (
                <>
                  <p className="text-sm text-text-secondary">A buyer is paying for this seat now. If they don&apos;t finish, it opens again when their hold runs out. Refresh to see.</p>
                  <dl className="divide-y divide-border empty:hidden">
                    <ChairRows seat={seat} />
                  </dl>
                </>
              ) : null}
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
