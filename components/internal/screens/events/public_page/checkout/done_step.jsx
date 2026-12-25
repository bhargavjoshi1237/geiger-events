"use client";

import {
  Armchair,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  Mail,
  MapPin,
  Share2,
  Ticket,
} from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import { cn } from "@/lib/utils";
import { sharePage } from "@/lib/events/share";
import { buildEventICS, downloadICS, eventCalendarEntry } from "@/lib/portal/calendar";
import { formatDate } from "../../sample_data";

import { WalletButtons } from "../../../orders/wallet_buttons";
import { seatLabelSummary } from "../tickets";
import { countedName } from "./order_payload";
import { PostPurchaseRequest } from "./post_purchase_request";
import { TicketEmailStatus } from "./ticket_email_status";

function SummaryRow({ icon: Icon, label, wrap = false, children }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <Icon className="h-4 w-4 shrink-0 text-text-tertiary" />
      <span className="shrink-0 text-text-secondary">{label}</span>
      <span className={cn("ml-auto min-w-0 text-right font-medium text-foreground", wrap ? "break-words" : "truncate")}>
        {children}
      </span>
    </div>
  );
}

export function DoneStep({ event, checkout, accentStyle, daConfig, live, onClose }) {
  const { regStatus, order, qty, doneTicketName, ticket, seatSel, email, name } = checkout;
  const isConfirmed = regStatus !== "Pending" && regStatus !== "Waitlisted";
  // The attached form's own wording is for a confirmed booking only.
  const own = isConfirmed && !order?.message ? event.registrationForm?.confirmation || {} : {};
  const calendarEntry = eventCalendarEntry(event);
  // The picked seats live in this tab only; after the trip to Stripe the label comes with the confirmed order.
  const seatLabel = seatSel?.seats?.length ? seatLabelSummary(seatSel.seats, seatSel.sections) : order?.seatLabel || "";
  // Paid orders coming back from Stripe show the ticket email's real state instead of a plain address row.
  const tracksEmail = isConfirmed && !!order?.sessionId;

  return (
    <div className="flex flex-col items-center gap-5 py-2 text-center">
      <div
        className={cn(
          "flex h-16 w-16 items-center justify-center rounded-full ring-8",
          regStatus === "Pending"
            ? "bg-amber-500/15 text-amber-400 ring-amber-500/5"
            : regStatus === "Waitlisted"
              ? "bg-violet-500/15 text-violet-300 ring-violet-500/5"
              : "bg-emerald-500/15 text-emerald-400 ring-emerald-500/5",
        )}
      >
        {regStatus === "Pending" ? (
          <Clock className="h-8 w-8" />
        ) : regStatus === "Waitlisted" ? (
          <ClipboardList className="h-8 w-8" />
        ) : (
          <CheckCircle2 className="h-8 w-8" />
        )}
      </div>

      <div className="space-y-1.5">
        <p className="text-xl font-semibold text-foreground">
          {order?.message
            ? "Your group order needs approval"
            : regStatus === "Pending"
            ? "Registration received"
            : regStatus === "Waitlisted"
              ? "You're on the waitlist"
              : own.title || "You're going!"}
        </p>
        <p className="mx-auto max-w-sm whitespace-pre-line text-sm text-text-secondary">
          {order?.message
            ? order.message
            : regStatus === "Pending"
            ? `Your registration for ${event.name} is pending approval.`
            : regStatus === "Waitlisted"
              ? `${event.name} is full — we've saved your place in line.`
              : own.body || `You're all set for ${event.name}.`}
        </p>
        {order?.preview ? (
          <div className="pt-1">
            <Badge variant="neutral">Preview — nothing saved</Badge>
          </div>
        ) : null}
      </div>

      {tracksEmail ? (
        <TicketEmailStatus sessionId={order.sessionId} email={email} orderId={order.orderId} />
      ) : null}

      <div className="w-full divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface-card">
        {isConfirmed ? (
          <SummaryRow icon={Ticket} label="Ticket" wrap>
            {countedName(qty, doneTicketName || ticket?.name)}
          </SummaryRow>
        ) : (
          <SummaryRow icon={ClipboardList} label="Status">
            {regStatus === "Pending" ? "Pending review" : "Waitlisted"}
          </SummaryRow>
        )}
        {isConfirmed && seatLabel ? (
          <SummaryRow icon={Armchair} label="Seats" wrap>
            {seatLabel}
          </SummaryRow>
        ) : null}
        <SummaryRow icon={CalendarCheck} label="When">
          {formatDate(event.date)}
          {event.time ? ` · ${event.time}` : ""}
        </SummaryRow>
        {event.venue ? (
          <SummaryRow icon={MapPin} label="Where">
            {event.venue}
          </SummaryRow>
        ) : null}
        {email && !tracksEmail ? (
          <SummaryRow
            icon={Mail}
            label={isConfirmed ? "Booked with" : "Your email"}
          >
            {email}
          </SummaryRow>
        ) : null}
        {isConfirmed && order?.orderId ? (
          <SummaryRow icon={CheckCircle2} label="Order">
            <span className="font-mono">
              #{String(order.orderId).slice(0, 8)}
            </span>
          </SummaryRow>
        ) : null}
      </div>

      {daConfig?.requestsEnabled && event.dietaryRequests?.enabled ? (
        <PostPurchaseRequest
          event={event}
          name={name}
          email={email}
          prompt={daConfig?.requestPrompt}
          accentStyle={accentStyle}
          live={live}
        />
      ) : null}

      {live && isConfirmed && order?.orderId ? <WalletButtons orderId={order.orderId} /> : null}

      {isConfirmed ? (
        <div className="flex w-full flex-wrap gap-2">
          {own.showCalendar !== false && buildEventICS(calendarEntry) ? (
            <Button
              variant="outline"
              className="flex-1 border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
              onClick={() => downloadICS(calendarEntry)}
            >
              <CalendarCheck className="h-4 w-4" /> Add to calendar
            </Button>
          ) : null}
          {own.showShare ? (
            <Button
              variant="outline"
              className="flex-1 border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
              onClick={() => sharePage(event.name)}
            >
              <Share2 className="h-4 w-4" /> Share
            </Button>
          ) : null}
          <Button
            style={accentStyle}
            className="flex-1 hover:opacity-90"
            onClick={onClose}
          >
            Done
          </Button>
        </div>
      ) : (
        <Button
          style={accentStyle}
          className="w-full hover:opacity-90"
          onClick={onClose}
        >
          Done
        </Button>
      )}

      {checkout.disclaimerSlot("checkout-done", "w-full text-left")}
    </div>
  );
}
