"use client";

import { useState } from "react";
import { ChevronDown, CircleAlert, EyeOff, Info, X } from "lucide-react";

import { Button, Select, SelectContent, SelectItem, SelectTrigger } from "@geiger/ui";
import { sectionTitle } from "@/lib/seating/seat_labels";
import { noteLines, seatLine } from "@/lib/seating/seat_rules";
import { cn } from "@/lib/utils";

import { clockFace, useCountdown } from "./public_page/checkout/hold_countdown";
import { QtyStepper } from "./public_page/checkout/qty_stepper";
import { Swatch } from "./seat_legend";
import { SectionView } from "./section_view";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const FOCUS = "rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

function RemoveButton(props) {
  return (
    <button
      type="button"
      className={cn("-mr-1.5 flex h-7 w-7 shrink-0 items-center justify-center text-text-tertiary transition-colors hover:text-foreground", FOCUS)}
      {...props}
    >
      <X className="h-4 w-4" />
    </button>
  );
}

// One chosen seat. Its place shows it on the map; a seat sold under several tickets also has its menu. `view` is the section when its photo goes here.
function SeatRow({ pick, section, view, onShow, onRemove, onTicket, formatPrice, disabled }) {
  const { seat, sale, ticket } = pick;
  const name = `row ${seat.rowLabel} seat ${seat.seatLabel}`;
  const choices = sale?.tickets.length > 1 ? sale.tickets : null;
  return (
    <li className="flex items-start gap-3 py-2">
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onShow(seat)}
          aria-label={`Show ${name} on the map`}
          className={cn("block max-w-full truncate text-left text-sm font-medium tabular-nums text-foreground underline-offset-4 hover:underline", FOCUS)}
        >
          {sectionTitle(section?.name)} · Row {seat.rowLabel} · Seat {seat.seatLabel}
        </button>
        {choices ? (
          <Select value={String(ticket?.id)} onValueChange={(id) => onTicket(seat.id, id)} disabled={disabled}>
            <SelectTrigger size="sm" aria-label={`Ticket for ${name}, ${ticket?.name || "Ticket"}`} className="mt-1.5 w-full text-xs">
              <span className="flex min-w-0 items-center gap-1.5">
                {sale.level ? <Swatch hex={sale.level.color} /> : null}
                <span className="truncate">{ticket?.name || "Ticket"}</span>
              </span>
            </SelectTrigger>
            <SelectContent>
              {choices.map((option) => (
                <SelectItem key={option.id} value={String(option.id)}>
                  {option.name || "Ticket"}
                  <span className="tabular-nums text-text-tertiary">{formatPrice(Number(option.price) || 0)}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p className="truncate text-xs text-text-secondary">{ticket?.name || "Not on sale any more"}</p>
        )}
        <SectionView section={view} className="mt-1.5" />
      </div>
      <span className="shrink-0 text-sm tabular-nums text-foreground">{formatPrice(Number(ticket?.price) || 0)}</span>
      <RemoveButton onClick={() => onRemove(seat)} disabled={disabled} aria-label={`Remove ${name}`} />
    </li>
  );
}

function Note({ as: Tag = "p", icon: Icon, warn = false, children, ...props }) {
  return (
    <Tag className={cn("flex items-start gap-1.5 text-xs", warn ? "font-medium text-amber-700 dark:text-amber-400" : "text-text-secondary")} {...props}>
      <Icon className="mt-px h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </Tag>
  );
}

// A restricted view is a warning; any other note is just something to know. Several long ones scroll, so the confirm button stays in view.
function SeatNotes({ notes }) {
  return (
    <ul
      aria-label="About your seats"
      tabIndex={notes.length > 1 ? 0 : undefined}
      className={cn("scrollbar-subtle max-h-16 space-y-1 overflow-y-auto lg:max-h-28", FOCUS)}
    >
      {notes.map(({ restricted, text }) => (
        <Note key={text} as="li" icon={restricted ? EyeOff : Info} warn={restricted}>
          {text}
        </Note>
      ))}
    </ul>
  );
}

// What the buyer has chosen and what it comes to, under the list. `picks` are the chosen seats, each { seat, sale, ticket };
// `needed` is how many the order wants, or 0 when that's up to the buyer; `movedFrom` is the ticket they came with, once a seat has moved
// them off it. With nothing chosen the list has the room to itself.
export function SeatOrder({
  picks,
  sections,
  standing,
  needed = 0,
  total,
  formatPrice,
  onShow,
  onRemove,
  onTicket,
  onClear,
  onConfirm,
  confirmLabel,
  movedFrom,
  problem,
  busy,
  accent,
  accentText,
  expiresAt,
  onExpire,
  className,
}) {
  const secondsLeft = useCountdown(expiresAt, onExpire);
  // On a phone the seats start folded away, so the map and the list keep their room.
  const [open, setOpen] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  const seats = picks.map((pick) => pick.seat);
  const held = seats.length > 0 || Boolean(standing);
  const notes = noteLines(seats, sections);
  const sectionById = new Map(sections.map((s) => [s.id, s]));
  // A section's photo is offered once, on the first seat chosen there.
  const firstIn = new Map();
  for (const seat of seats) if (!firstIn.has(seat.sectionId)) firstIn.set(seat.sectionId, seat.id);
  const count = standing ? plural(standing.qty, "place") : needed > seats.length ? `${seats.length} of ${plural(needed, "seat")}` : plural(seats.length, "seat");

  return (
    <>
      <p aria-live="polite" className="sr-only">
        {standing
          ? `${plural(standing.qty, "standing place")} in ${standing.name}, ${formatPrice(total)} total.`
          : held
            ? [`${plural(seats.length, "seat")} held: ${seatLine(seats, sections)}, ${formatPrice(total)} total.`, ...notes.map((note) => `${note.text}.`)].join(" ")
            : "No seats selected."}
      </p>
      {held ? (
        <div className={cn("border-t border-border bg-surface-card px-4 pb-4 pt-3.5", className)}>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="seat-order-lines"
            onClick={() => setOpen(!open)}
            className={cn("flex w-full items-center justify-between gap-3 text-left text-base font-semibold text-foreground", FOCUS)}
          >
            Subtotal
            <span className="flex items-center gap-2 tabular-nums">
              {formatPrice(total)}
              <ChevronDown className={cn("h-4 w-4 text-text-tertiary transition-transform", open && "rotate-180")} />
            </span>
          </button>
          <p className="mt-0.5 flex items-center justify-between gap-3 text-xs tabular-nums text-text-secondary">
            {count}
            {secondsLeft > 0 ? (
              <span className={secondsLeft <= 60 ? "font-medium text-amber-700 dark:text-amber-400" : undefined}>Held for {clockFace(secondsLeft)}</span>
            ) : null}
          </p>

          {movedFrom ? (
            <p className="mt-1 text-xs text-text-secondary">
              Changed from {movedFrom.name || "your ticket"}, {formatPrice(Number(movedFrom.price) || 0)} each
            </p>
          ) : null}

          <div id="seat-order-lines" hidden={!open} className="mt-2 border-t border-border pt-1">
            {standing ? (
              <div className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{standing.name}</p>
                  <p className="text-xs text-text-secondary">Standing</p>
                  <SectionView section={sectionById.get(standing.id)} className="mt-1.5" />
                </div>
                {standing.onQty ? (
                  <QtyStepper
                    qty={standing.qty}
                    setQty={(next) => standing.onQty(next(standing.qty))}
                    max={standing.max}
                    accent={{ color: accent || "var(--primary)" }}
                  />
                ) : null}
                <RemoveButton onClick={onClear} disabled={busy} aria-label={`Remove ${standing.name}`} />
              </div>
            ) : (
              <>
                <ul className="scrollbar-subtle -mx-1.5 max-h-28 overflow-y-auto overflow-x-hidden px-1.5 lg:max-h-44">
                  {picks.map((pick) => (
                    <SeatRow
                      key={pick.seat.id}
                      pick={pick}
                      section={sectionById.get(pick.seat.sectionId)}
                      view={firstIn.get(pick.seat.sectionId) === pick.seat.id ? sectionById.get(pick.seat.sectionId) : null}
                      onShow={onShow}
                      onRemove={onRemove}
                      onTicket={onTicket}
                      formatPrice={formatPrice}
                      disabled={busy}
                    />
                  ))}
                </ul>
                {seats.length > 1 ? (
                  <button
                    type="button"
                    onClick={onClear}
                    disabled={busy}
                    className={cn("mt-1 text-xs text-text-tertiary underline-offset-4 transition-colors hover:text-foreground hover:underline", FOCUS)}
                  >
                    Remove All
                  </button>
                ) : null}
              </>
            )}
          </div>

          {notes.length || problem ? (
            <div className="mt-2 space-y-1">
              {notes.length ? <SeatNotes notes={notes} /> : null}
              {problem ? (
                <Note icon={CircleAlert} warn id="seat-choice-problem" aria-live="polite">
                  {problem}
                </Note>
              ) : null}
            </div>
          ) : null}

          <Button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            aria-describedby={problem ? "seat-choice-problem" : undefined}
            className="mt-3 h-11 w-full text-sm font-semibold"
            style={accent ? { backgroundColor: accent, color: accentText } : undefined}
          >
            {standing ? "Continue" : confirmLabel}
          </Button>
        </div>
      ) : null}
    </>
  );
}
