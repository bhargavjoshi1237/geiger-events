"use client";

import { Armchair, EyeOff, Info, Users } from "lucide-react";

import { Button, LogoLoading } from "@geiger/ui";
import { noteLines, seatLine } from "@/lib/seating/seat_rules";
import { cn } from "@/lib/utils";

import { clockFace, useCountdown } from "./hold_countdown";

function Panel({ icon: Icon, title, children, action }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-surface-card px-4 py-3">
      {Icon ? <Icon className="h-4 w-4 shrink-0 text-text-tertiary" /> : <LogoLoading size={28} />}
      <div className="min-w-0 flex-1 basis-40">
        <p className="break-words text-sm font-medium text-foreground">{title}</p>
        {children}
      </div>
      {action}
    </div>
  );
}

const PanelButton = (props) => (
  <Button
    type="button"
    size="sm"
    variant="outline"
    className="shrink-0 border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
    {...props}
  />
);

const Note = ({ children }) => <p className="text-xs text-text-secondary">{children}</p>;

// The places this order is for, shown before the buyer pays, with a way back to the map.
export function SeatSummary({ checkout }) {
  const { seatSel, lines, money, autoSeats, seatMode, retryAutoSeats, chooseOnMap, busy } = checkout;
  const secondsLeft = useCountdown(seatSel?.seatIds?.length ? seatSel.expiresAt : null);

  let panel = null;
  if (autoSeats.failed) {
    panel = (
      <Panel
        icon={Armchair}
        title="We couldn't pick your seats"
        action={
          <span className="flex gap-2">
            <PanelButton onClick={retryAutoSeats}>Try again</PanelButton>
            <PanelButton onClick={chooseOnMap}>Choose on the map</PanelButton>
          </span>
        }
      />
    );
  } else if (autoSeats.pending) {
    panel = <Panel title="Finding the best seats together…" />;
  } else if (autoSeats.standing) {
    const { zones, left } = autoSeats.standing;
    panel = zones.length ? (
      <Panel icon={Users} title={`Standing · ${zones.join(", ")}`}>
        <Note>{left > 0 ? `No seat numbers. ${left} place${left === 1 ? "" : "s"} left.` : "Sold out."}</Note>
      </Panel>
    ) : null;
  } else if (seatSel?.seatIds?.length && seatMode === "map-first") {
    const notes = noteLines(seatSel.seats, seatSel.sections);
    panel = (
      <Panel
        icon={Armchair}
        title={lines ? `${seatSel.seats.length} seats` : seatLine(seatSel.seats, seatSel.sections)}
        action={
          <PanelButton disabled={busy} onClick={chooseOnMap}>
            {seatSel.auto ? "Choose on the map" : "Change seats"}
          </PanelButton>
        }
      >
        {lines ? (
          <ul className="my-1 space-y-1 text-xs text-text-secondary">
            {lines.map((line) => (
              <li key={line.ticketId} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words">
                  <span className="font-medium text-foreground">
                    {line.qty} × {line.name}
                  </span>{" "}
                  {seatLine(seatSel.seats.filter((seat) => line.seatIds.includes(seat.id)), seatSel.sections)}
                </span>
                <span className="shrink-0 tabular-nums">{line.price > 0 ? money(line.price * line.qty) : "Free"}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {notes.map(({ restricted, text }) => {
          const Icon = restricted ? EyeOff : Info;
          return (
            <p
              key={text}
              className={cn("flex items-start gap-1 text-xs", restricted ? "font-medium text-amber-700 dark:text-amber-400" : "text-text-secondary")}
            >
              <Icon className="mt-0.5 h-3 w-3 shrink-0" />
              <span className="min-w-0 break-words">{text}</span>
            </p>
          );
        })}
        <Note>
          {seatSel.auto ? "Our best available seats. " : ""}
          {secondsLeft > 0 ? <span className="tabular-nums">Held for {clockFace(secondsLeft)}</span> : null}
        </Note>
      </Panel>
    );
  } else if (seatSel?.standing && seatMode === "map-first") {
    panel = (
      <Panel
        icon={Users}
        title={`Standing · ${seatSel.standing.name}`}
        action={
          <PanelButton disabled={busy} onClick={chooseOnMap}>
            Change
          </PanelButton>
        }
      >
        <Note>No seat numbers.</Note>
      </Panel>
    );
  }

  return (
    <div aria-live="polite" className="empty:hidden">
      {panel}
    </div>
  );
}
