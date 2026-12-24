"use client";

import { CircleAlert, EyeOff, Info, Timer, X } from "lucide-react";

import { Button, Select, SelectContent, SelectItem, SelectTrigger } from "@geiger/ui";
import { noteLines, seatLine } from "@/lib/seating/seat_rules";
import { cn } from "@/lib/utils";

import { clockFace } from "./public_page/checkout/hold_countdown";
import { QtyStepper } from "./public_page/checkout/qty_stepper";
import { SeatLegend, Swatch } from "./seat_legend";
import { SectionView } from "./section_view";

// Picks sharing a row, in the order the buyer chose them. Only a section's first row has its `view`, so the photo is offered once.
function groupByRow(picks, sections) {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const seen = new Set();
  const rows = new Map();
  for (const pick of picks) {
    const { sectionId, rowLabel } = pick.seat;
    const key = `${sectionId}::${rowLabel}`;
    if (!rows.has(key)) {
      const section = byId.get(sectionId);
      rows.set(key, { key, section: section?.name || "—", view: seen.has(sectionId) ? null : section, row: rowLabel, picks: [] });
      seen.add(sectionId);
    }
    rows.get(key).picks.push(pick);
  }
  return [...rows.values()];
}

function Heading({ first, second, view }) {
  return (
    <div className="flex items-center gap-2">
      <p className="flex min-w-0 items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-text-tertiary">
        <span className="truncate">{first}</span>
        <span className="text-border-strong">/</span>
        <span className="truncate">{second}</span>
      </p>
      <SectionView section={view} />
    </div>
  );
}

// A restricted view is a warning; any other note is just something to know. Several long ones scroll, so the confirm button stays in view.
function SeatNotes({ notes }) {
  return (
    <ul
      aria-label="About your seats"
      tabIndex={notes.length > 1 ? 0 : undefined}
      className="max-h-16 w-full space-y-1 overflow-y-auto rounded text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:max-h-28"
    >
      {notes.map(({ restricted, text }) => {
        const Icon = restricted ? EyeOff : Info;
        return (
          <li
            key={text}
            className={cn(
              "flex items-start gap-1.5",
              restricted ? "font-medium text-amber-700 dark:text-amber-400" : "text-text-secondary",
            )}
          >
            <Icon className="mt-0.5 h-3 w-3 shrink-0" />
            <span className="min-w-0 break-words">{text}</span>
          </li>
        );
      })}
    </ul>
  );
}

// One seat and its ticket: a menu when the seat sells under several, plain text when there's nothing to choose.
function SeatTicket({ pick, onTicket, formatPrice, disabled }) {
  const { seat, sale, ticket } = pick;
  const content = (
    <span className="flex min-w-0 items-center gap-1.5">
      {sale?.level ? <Swatch band={{ hex: sale.level.color }} /> : null}
      <span className="shrink-0 font-semibold tabular-nums text-foreground">{seat.seatLabel}</span>
      <span className="truncate text-text-secondary">{ticket?.name || "Ticket"}</span>
    </span>
  );
  if (!(sale?.tickets.length > 1)) {
    return <span className="flex h-8 items-center rounded-md bg-surface-active px-2 text-xs">{content}</span>;
  }
  return (
    <Select value={String(ticket.id)} onValueChange={(id) => onTicket(seat.id, id)} disabled={disabled}>
      <SelectTrigger
        size="sm"
        aria-label={`Ticket for row ${seat.rowLabel} seat ${seat.seatLabel}, ${ticket.name || "Ticket"}`}
        className="min-w-0 gap-1 px-2 py-0 text-xs"
      >
        {content}
      </SelectTrigger>
      <SelectContent>
        {sale.tickets.map((option) => (
          <SelectItem key={option.id} value={String(option.id)}>
            {option.name || "Ticket"}
            <span className="tabular-nums text-text-tertiary">{formatPrice(Number(option.price) || 0)}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// `picks` are the chosen seats, each { seat, sale, ticket }. `legend` is null when it's shown above the map instead.
export function SelectionBar({
  picks,
  sections,
  standing,
  total,
  legend,
  hasRestricted,
  formatPrice,
  onTicket,
  onClear,
  onConfirm,
  confirmLabel,
  problem,
  busy,
  accent,
  secondsLeft,
  holdSeconds,
  coverUrl,
}) {
  const seats = picks.map((pick) => pick.seat);
  const groups = groupByRow(picks, sections);
  const held = seats.length > 0 || Boolean(standing);
  // Seat numbers alone say enough until there's a ticket to choose, or more than one kind in the order.
  const byTicket = picks.some((p) => p.sale?.tickets.length > 1) || new Set(picks.map((p) => p.ticket?.id)).size > 1;
  const notes = noteLines(seats, sections);
  const urgent = secondsLeft > 0 && secondsLeft <= 60;
  const remaining = holdSeconds > 0 ? Math.min(1, secondsLeft / holdSeconds) : 0;

  const clear = (
    <li className="flex items-center">
      <button
        type="button"
        onClick={onClear}
        className="ml-1 inline-flex items-center gap-0.5 text-[11px] text-text-tertiary transition-colors hover:text-foreground"
      >
        <X className="h-3 w-3" />
        Clear
      </button>
    </li>
  );

  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden rounded-xl transition-colors",
        held
          ? "bg-surface-card shadow-lg shadow-black/20"
          : "bg-surface-subtle",
      )}
    >
      {held && coverUrl ? (
        <>
          <img
            src={coverUrl}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full scale-105 object-cover opacity-25 blur-[2px]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-surface-card via-surface-card/92 to-surface-card/75"
          />
        </>
      ) : null}
      <p aria-live="polite" className="sr-only">
        {standing
          ? `${standing.qty} standing place${standing.qty === 1 ? "" : "s"} in ${standing.name}, ${formatPrice(total)} total.`
          : held
            ? [
                `${seats.length} seat${seats.length === 1 ? "" : "s"} held: ${seatLine(seats, sections)}, ${formatPrice(total)} total.`,
                ...notes.map((note) => `${note.text}.`),
              ].join(" ")
            : "No seats selected."}
      </p>

      {held && secondsLeft > 0 ? (
        <div className="absolute inset-x-0 bottom-0 z-10 h-0.5">
          <div
            className={cn(
              "h-full transition-[width] duration-1000 ease-linear",
              urgent ? "bg-amber-400" : "bg-primary",
            )}
            style={{
              width: `${remaining * 100}%`,
              backgroundColor: urgent ? undefined : accent || undefined,
            }}
          />
        </div>
      ) : null}

      {!held ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5">
          {legend ? <SeatLegend bands={legend} hasRestricted={hasRestricted} formatPrice={formatPrice} /> : null}
          <p className="text-xs text-text-tertiary">
            Tap a seat on the map, or pick from the list.
          </p>
        </div>
      ) : (
        <div className="relative flex flex-wrap items-stretch gap-y-4 px-4 py-3 sm:flex-nowrap">
          <div className="flex w-full min-w-0 flex-wrap items-center gap-x-8 gap-y-3 pr-3 sm:w-auto sm:flex-1">
            <div className={cn("min-w-0", byTicket && "w-full sm:w-auto sm:flex-1")}>
              {standing ? (
                <>
                  <Heading first={standing.name} second="Standing" view={sections.find((s) => s.id === standing.id)} />
                  <ul className="mt-1.5 flex flex-wrap items-center gap-1">
                    <li>
                      {standing.onQty ? (
                        <QtyStepper
                          qty={standing.qty}
                          setQty={(next) => standing.onQty(next(standing.qty))}
                          max={standing.max}
                          accent={{ color: accent || "var(--primary)" }}
                        />
                      ) : (
                        <span className="text-sm font-medium tabular-nums text-foreground">
                          {standing.qty} place{standing.qty === 1 ? "" : "s"}
                        </span>
                      )}
                    </li>
                    {clear}
                  </ul>
                </>
              ) : (
                <div className={cn("flex flex-wrap gap-x-6 gap-y-2.5", byTicket && "-m-1 max-h-32 overflow-y-auto p-1")}>
                  {groups.map((group, i) => (
                    <div key={group.key} className={cn("min-w-0", byTicket && "w-full sm:w-auto")}>
                      <Heading first={`Sec ${group.section}`} second={`Row ${group.row}`} view={group.view} />
                      <ul
                        className={cn(
                          "mt-1.5 gap-1",
                          byTicket ? "grid grid-cols-2 sm:flex sm:flex-wrap" : "flex flex-wrap items-center",
                        )}
                      >
                        {group.picks.map((pick) =>
                          byTicket ? (
                            <li key={pick.seat.id} className="min-w-0 sm:w-40">
                              <SeatTicket pick={pick} onTicket={onTicket} formatPrice={formatPrice} disabled={busy} />
                            </li>
                          ) : (
                            <li
                              key={pick.seat.id}
                              className="rounded bg-surface-active px-1.5 py-0.5 text-xs font-medium tabular-nums text-foreground"
                            >
                              {pick.seat.seatLabel}
                            </li>
                          ),
                        )}
                        {i === groups.length - 1 ? clear : null}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="shrink-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-tertiary">
                Total
              </p>
              <p className="text-2xl font-semibold leading-tight tracking-tight tabular-nums text-foreground">
                {formatPrice(total)}
              </p>
            </div>

            {notes.length ? <SeatNotes notes={notes} /> : null}
          </div>

          <div
            aria-hidden="true"
            className="relative -my-3 hidden w-px shrink-0 border-l border-dashed border-border-strong sm:block"
          >
            <span className="absolute -top-2 left-1/2 h-4 w-4 -translate-x-1/2 rounded-full bg-surface-subtle" />
            <span className="absolute -bottom-2 left-1/2 h-4 w-4 -translate-x-1/2 rounded-full bg-surface-subtle" />
          </div>

          <div className="flex w-full flex-col items-stretch justify-center gap-1.5 sm:w-auto sm:min-w-[11.5rem] sm:max-w-[15rem] sm:pl-5">
            {secondsLeft > 0 ? (
              <span
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 text-xs tabular-nums",
                  urgent ? "font-semibold text-amber-600 dark:text-amber-400" : "text-text-secondary",
                )}
              >
                <Timer className="h-3.5 w-3.5" />
                Held {clockFace(secondsLeft)}
              </span>
            ) : null}
            {problem ? (
              <p
                id="seat-choice-problem"
                aria-live="polite"
                className="flex items-start gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400"
              >
                <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {problem}
              </p>
            ) : null}
            <Button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              aria-describedby={problem ? "seat-choice-problem" : undefined}
              className="h-11 w-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
              style={accent ? { backgroundColor: accent } : undefined}
            >
              {standing ? "Continue" : confirmLabel}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
