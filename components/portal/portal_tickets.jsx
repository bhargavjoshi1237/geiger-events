"use client";

import React, { useMemo, useState } from "react";
import {
  Armchair,
  Ticket,
  Clock,
  MapPin,
  CalendarDays,
  MessageSquare,
  RotateCcw,
  Loader2,
  User,
  Building2,
  Package,
  Check,
  LucideArrowDown,
  LucideArrowUp,
} from "lucide-react";

import { EmptyState, StatusPill, ScreenHeader } from "@/components/internal/shared/screen_kit";
import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { Button } from "@geiger/ui/button";
import { Textarea } from "@geiger/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import {
  TicketStubRow,
  SectionTitle,
  TicketQr,
  CalendarButton,
  DirectionsButton,
  money,
  fmtDate,
  fmtDay,
  isUpcoming,
  totalLabel,
} from "./portal_kit";
import { TicketOffers } from "./ticket_offers";
import { BuyerActions } from "@/components/internal/screens/orders/buyer_actions";
import { locationText } from "@/lib/portal/calendar";
import { seatNotes } from "@/lib/seating/seat_fields";

export const REFUND_STATUS = {
  Requested: { label: "Refund requested", dotClass: "bg-amber-400" },
  Approved: { label: "Refund approved", dotClass: "bg-emerald-400" },
  Denied: { label: "Refund denied", dotClass: "bg-red-400" },
  Refunded: { label: "Refunded", dotClass: "bg-sky-400" },
};

function TicketCard({ t, onOpen }) {
  const dateLabel = t.eventDate ? fmtDate(t.eventDate) : "Date TBA";
  const meta = [
    { label: `${t.quantity} ticket${t.quantity > 1 ? "s" : ""}` },
    t.seatLabel ? { label: t.seatLabel } : null,
    { label: t.eventTime ? `${dateLabel} · ${t.eventTime}` : dateLabel },
    t.venue || t.city ? { label: [t.venue, t.city].filter(Boolean).join(", ") } : null,
    t.refund ? { label: REFUND_STATUS[t.refund.status]?.label || "Refund", muted: true } : null,
  ].filter(Boolean);

  return (
    <TicketStubRow
      onClick={() => onOpen(t)}
      image={t.coverUrl}
      name={t.eventName}
      description={t.ticket || "Admission"}
      meta={meta}
      stubValue={Number(t.total) > 0 ? money(t.total, t.currency) : "Free"}
      stubLabel={t.paidFor ? "price" : t.payInParts ? "total" : "paid"}
    />
  );
}

function Row({ icon: Icon, label, children }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="flex shrink-0 items-center gap-1.5 text-text-secondary">
        {Icon ? <Icon className="h-3.5 w-3.5" /> : null}
        {label}
      </span>
      <span className="min-w-0 break-words text-right text-foreground">{children}</span>
    </div>
  );
}

export function RefundPanel({ ticket, onRequestRefund }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  if (ticket.refund) {
    return (
      <div className="rounded-xl border border-border bg-surface-card p-3 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-text-secondary">Refund</span>
          <StatusPill status={ticket.refund.status} map={REFUND_STATUS} />
        </div>
        {ticket.refund.reason ? (
          <p className="mt-1 text-xs text-text-tertiary">“{ticket.refund.reason}”</p>
        ) : null}
      </div>
    );
  }

  // Only paid, still-confirmed orders can be refunded.
  if (!ticket.paid || ticket.status !== "confirmed") return null;

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="border-border bg-surface-card text-foreground hover:bg-surface-hover"
      >
        <RotateCcw className="h-4 w-4" /> Request Refund
      </Button>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-border bg-surface-card p-3">
      <p className="text-sm font-medium text-foreground">Request A Refund</p>
      <Textarea
        rows={3}
        value={reason}
        autoFocus
        onChange={(e) => setReason(e.target.value)}
        placeholder="Tell the organiser why (optional)…"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const ok = await onRequestRefund(ticket, reason);
            setBusy(false);
            if (ok) setOpen(false);
          }}
          className="bg-primary text-primary-foreground hover:bg-primary/90"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Submit Request"}
        </Button>
      </div>
    </div>
  );
}

// What this ticket entitles the buyer to pick up on the day. Derived live from
// the organiser's allocation rules, so it stays correct if they change them.
function CollectSection({ entitlements }) {
  if (!entitlements?.length) return null;
  return (
    <div className="space-y-2 rounded-xl border border-border bg-surface-card p-4 text-sm">
      <p className="font-medium text-foreground">Collect at the event</p>
      <p className="text-xs text-text-secondary">
        Show the QR above at the desk to pick these up.
      </p>
      <ul className="space-y-2 pt-1">
        {entitlements.map((e) => {
          const done = e.remaining <= 0;
          return (
            <li key={e.allocationId} className="flex items-center gap-3">
              {e.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={e.imageUrl}
                  alt=""
                  className="h-9 w-9 shrink-0 rounded-lg border border-border object-cover"
                />
              ) : (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-subtle text-text-tertiary">
                  <Package className="h-4 w-4" />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-foreground">{e.name}</span>
                <span className="block truncate text-xs text-text-secondary">
                  {done
                    ? "Collected"
                    : `${e.collected} of ${e.entitled} collected`}
                  {e.periodLabel ? ` · ${e.periodLabel}` : ""}
                </span>
              </span>
              {done ? (
                <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="Collected" />
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function TicketDialog({ ticket, onClose, onMessage, onRequestRefund, onChanged }) {
  const loc = ticket ? locationText(ticket) : "";
  return (
    <Dialog open={Boolean(ticket)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        {ticket ? (
          <>
            <DialogHeader>
              <DialogTitle>{ticket.eventName}</DialogTitle>
            </DialogHeader>

            <TicketQr orderId={ticket.id} live={ticket.liveCode} />
            <p className="-mt-2 text-center text-xs text-text-tertiary">
              Please Present At Entrance · {ticket.orderCode}
            </p>
            {ticket.seatLabel ? (
              <p className="flex items-start justify-center gap-1.5 text-center text-base font-semibold text-foreground">
                <Armchair className="mt-1 h-4 w-4 shrink-0 text-text-tertiary" />
                <span className="min-w-0 break-words">{ticket.seatLabel}</span>
              </p>
            ) : null}
            {seatNotes(ticket.seats).map((note) => (
              <p key={note} className="-mt-2 text-center text-xs text-text-secondary">{note}</p>
            ))}

            <div className="space-y-2 rounded-xl border border-border bg-surface-card p-4 text-sm">
              {ticket.lines?.length > 1 ? (
                ticket.lines.map((line) => (
                  <Row key={line.ticketId} icon={Ticket} label="Ticket">
                    {line.name} × {line.qty}
                  </Row>
                ))
              ) : (
                <Row icon={Ticket} label="Ticket">
                  {ticket.ticket || "Admission"} × {ticket.quantity}
                </Row>
              )}
              {ticket.seatLabel ? (
                <Row icon={Armchair} label={ticket.seats?.length > 1 ? "Seats" : "Seat"}>
                  {ticket.seatLabel}
                </Row>
              ) : null}
              {ticket.buyerName ? (
                <Row icon={User} label="Attendee">
                  {ticket.buyerName}
                </Row>
              ) : null}
              <Row icon={CalendarDays} label="When">
                {ticket.eventDate ? fmtDay(ticket.eventDate) : "TBA"}
                {ticket.eventTime ? ` · ${ticket.eventTime}` : ""}
              </Row>
              {loc ? (
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-text-secondary">
                      <MapPin className="h-3.5 w-3.5" />
                      Where
                    </span>
                    <details className="group max-w-[12rem] text-right">
                      <summary className=" flex cursor-pointer list-none text-foreground hover:text-text-secondary">
                        <span className="block truncate">
                          {ticket.address || loc}
                        </span>
                        <span className="block text-xs text-text-secondary group-open:hidden">
                          <LucideArrowDown className="ml-1 inline h-3 w-3" />
                        </span>
                        <span className="hidden text-xs text-text-secondary group-open:block">
                          <LucideArrowUp className="ml-1 inline h-3 w-3" />
                        </span>
                      </summary>
                      <p className="mt-2 whitespace-pre-wrap break-words text-xs text-text-secondary">
                        {loc}
                      </p>
                    </details>
                  </div>
              ) : null}
              {ticket.timezone ? (
                <Row icon={Clock} label="Timezone">
                  {ticket.timezone}
                </Row>
              ) : null}
              {ticket.organizer ? (
                <Row icon={Building2} label="Organiser">
                  {ticket.organizer}
                </Row>
              ) : null}
            </div>

            <CollectSection entitlements={ticket.entitlements} />

            {/* Purchase breakdown */}
            <div className="space-y-2 rounded-xl border border-border bg-surface-card p-4 text-sm">
              <Row label="Order">{ticket.orderCode}</Row>
              {ticket.createdAt ? <Row label="Purchased">{fmtDate(ticket.createdAt)}</Row> : null}
              {ticket.receivedFrom ? <Row label="Received from">{ticket.receivedFrom}</Row> : null}
              {ticket.slot ? (
                <Row label="Slot">
                  {ticket.slot.label}
                  {ticket.slot.band ? ` · ${ticket.slot.band}` : ""}
                </Row>
              ) : null}
              {ticket.offerings?.length ? (
                <div>
                  <p className="text-text-secondary">Add-ons</p>
                  <ul className="mt-1 space-y-0.5">
                    {ticket.offerings.map((o, i) => (
                      <li key={i} className="text-xs text-foreground">
                        {typeof o === "string" ? o : o?.name || o?.label || JSON.stringify(o)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {ticket.purchasables?.length ? (
                <div>
                  <p className="text-text-secondary">Purchasables</p>
                  <ul className="mt-1 space-y-0.5">
                    {ticket.purchasables.map((p, i) => (
                      <li key={i} className="flex justify-between text-xs text-foreground">
                        <span>
                          {p?.name || "Add-on"}
                          {p?.quantity > 1 ? ` × ${p.quantity}` : ""}
                        </span>
                        {p?.total > 0 ? (
                          <span className="tabular-nums text-text-secondary">
                            {money(p.total, ticket.currency)}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {ticket.bundle ? (
                <div>
                  <p className="text-text-secondary">Bundle · {ticket.bundle.name}</p>
                  {Array.isArray(ticket.bundle.items) ? (
                    <ul className="mt-1 space-y-0.5">
                      {ticket.bundle.items.map((it, i) => (
                        <li key={i} className="text-xs text-foreground">
                          {it?.name || "Ticket"}
                          {it?.qty > 1 ? ` × ${it.qty}` : ""}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
              {ticket.group?.size ? (
                <Row label="Group order">1 of {ticket.group.size}</Row>
              ) : null}
              {ticket.discount ? (
                <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                  <span>Discount ({ticket.discount.code})</span>
                  <span className="tabular-nums">−{money(ticket.discount.amount, ticket.currency)}</span>
                </div>
              ) : null}
              {/* Order-level amounts only on single-buyer orders — group rows show
                  each attendee's own share as the total. */}
              {!ticket.group && ticket.earlybird?.amount > 0 ? (
                <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                  <span>Early bird</span>
                  <span className="tabular-nums">−{money(ticket.earlybird.amount, ticket.currency)}</span>
                </div>
              ) : null}
              {!ticket.group && ticket.donation?.amount > 0 ? (
                <div className="flex items-center justify-between">
                  <span className="text-text-secondary">
                    Donation{ticket.donation.cause ? ` · ${ticket.donation.cause}` : ""}
                  </span>
                  <span className="tabular-nums text-foreground">{money(ticket.donation.amount, ticket.currency)}</span>
                </div>
              ) : null}
              {ticket.tax ? (
                <div className="flex items-center justify-between">
                  <span className="text-text-secondary">{ticket.tax.inclusive ? "Includes tax" : "Tax"}</span>
                  <span className="tabular-nums text-foreground">{money(ticket.tax.amount, ticket.currency)}</span>
                </div>
              ) : null}
              <div className="mt-1 flex items-center justify-between gap-3 border-t border-border pt-2 font-semibold text-foreground">
                <span className="min-w-0">{totalLabel(ticket)}</span>
                <span className="shrink-0 tabular-nums">{money(ticket.total, ticket.currency)}</span>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-2">
              <CalendarButton order={ticket} />
              <DirectionsButton order={ticket} />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onMessage(ticket)}
                className="border-border bg-surface-card text-foreground hover:bg-surface-hover"
              >
                <MessageSquare className="h-4 w-4" /> Message Organiser
              </Button>
            </div>

            <BuyerActions key={ticket.id} order={ticket} onChanged={onChanged} refundPanel={<RefundPanel ticket={ticket} onRequestRefund={onRequestRefund} />} />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function PortalTickets({ tickets, offers, onMessage, onRequestRefund, onChanged }) {
  const [open, setOpen] = useState(null);

  const { upcoming, past } = useMemo(() => {
    const up = [];
    const pa = [];
    for (const t of tickets || []) (isUpcoming(t.eventDate) ? up : pa).push(t);
    return { upcoming: up, past: pa };
  }, [tickets]);

  // Keep the open dialog's data fresh after a refetch. A ticket that went to someone else closes.
  const openTicket = useMemo(
    () => (open ? (tickets || []).find((t) => t.id === open.id) || null : null),
    [open, tickets],
  );

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Tickets"
        description="Your tickets, ready to scan at the door. Tap one for the QR, calendar and directions."
      />

      <TicketOffers offers={offers} onChanged={onChanged} />

      {!tickets?.length ? (
        <div className="rounded-xl border border-border bg-surface-subtle">
          <EmptyState
            icon={Ticket}
            title="No tickets yet"
            description="Buy a ticket to any event and it'll appear here, ready to scan at the door."
          />
        </div>
      ) : (
        <div className="space-y-8">
          {upcoming.length ? (
            <section>
              <SectionTitle>Upcoming</SectionTitle>
              <div className="space-y-3">
                {upcoming.map((t) => (
                  <TicketCard key={t.id} t={t} onOpen={setOpen} />
                ))}
              </div>
            </section>
          ) : null}

          {past.length ? (
            <section>
              <SectionTitle>Past</SectionTitle>
              <div className="space-y-3 opacity-75">
                {past.map((t) => (
                  <TicketCard key={t.id} t={t} onOpen={setOpen} />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}

      <TicketDialog
        ticket={openTicket}
        onClose={() => setOpen(null)}
        onMessage={(t) => {
          setOpen(null);
          onMessage?.(t);
        }}
        onRequestRefund={onRequestRefund}
        onChanged={onChanged}
      />
    </MainScreenWrapper>
  );
}

export default PortalTickets;
