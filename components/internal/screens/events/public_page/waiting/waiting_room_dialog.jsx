"use client";

import React from "react";
import { Clock, Hourglass, Loader2, PartyPopper, TimerOff, Users } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@geiger/ui/dialog";

import { clockFace, useCountdown } from "../checkout/hold_countdown";

const at = (value, timezone) => {
  try {
    return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: timezone || undefined, timeZoneName: "short" }).format(new Date(value));
  } catch {
    return new Date(value).toLocaleString("en-US");
  }
};

// The words for each state; `until` is the moment the clock counts down to.
function words(answer, room, timezone) {
  switch (answer?.state) {
    case "early":
      return { icon: Clock, title: "The waiting room isn't open yet", text: `It opens on ${at(answer.opensAt, timezone)}, and tickets go on sale on ${at(answer.startsAt, timezone)}. Keep this window open and you'll go in by yourself.`, until: answer.opensOn, untilLabel: "Opens in" };
    case "before":
      return answer.startsOn > Date.now()
        ? { icon: Hourglass, title: "You're in the waiting room", text: `Tickets go on sale on ${at(answer.startsAt, timezone)}. Everyone who is here by then gets a random place in line, so there's no need to refresh.`, until: answer.startsOn, untilLabel: "Starts in" }
        : { icon: Hourglass, title: "Finding your place in line", text: "This takes a few seconds." };
    case "waiting":
      return { icon: Users, title: answer.ahead > 0 ? "You're in line" : "You're next", ahead: answer.ahead, text: `Keep this page open. When it's your turn, you'll have ${room.minutes} minutes to buy your tickets.` };
    case "in":
      return { icon: PartyPopper, title: "It's your turn", text: "Choose your tickets before your time runs out.", until: answer.endsOn, untilLabel: "Time left" };
    case "over":
      return { icon: TimerOff, title: "Your time ran out", text: "The next person in line has your turn now. Nothing was charged. Join the line again to get another turn." };
    default:
      return { icon: Hourglass, title: "Checking your place in line", text: "" };
  }
}

// The window a buyer waits in. Closing it keeps their place; leaving the line gives it up.
export function WaitingRoomDialog({ event, line, accent }) {
  const { answer, room, problem, busy } = line;
  const { icon: Icon, title, text, ahead, until, untilLabel } = words(answer, room, event.timezone);
  const left = useCountdown(until || null);
  const accentStyle = { backgroundColor: accent?.color, color: accent?.text };
  const queued = ["before", "waiting"].includes(answer?.state);
  return (
    <Dialog open={line.open} onOpenChange={(next) => !next && line.close()}>
      <DialogContent className="max-w-md">
        <div className="flex flex-col items-center gap-5 py-3 text-center">
          <Icon className="h-11 w-11 text-foreground" strokeWidth={1.5} aria-hidden="true" />
          <DialogHeader className="items-center gap-1.5 text-center sm:text-center">
            <DialogTitle className="text-xl font-semibold">{title}</DialogTitle>
            <DialogDescription className="mx-auto max-w-sm text-sm text-text-secondary">{text}</DialogDescription>
          </DialogHeader>
          {ahead > 0 ? (
            <p className="text-sm text-text-secondary" aria-live="polite">
              <span className="block text-5xl font-semibold leading-tight tabular-nums text-foreground">{ahead.toLocaleString("en-US")}</span>
              {ahead === 1 ? "person ahead of you" : "people ahead of you"}
            </p>
          ) : null}
          {left > 0 && left < 6000 ? (
            <p className="text-sm text-text-secondary">
              {untilLabel} <span className="font-medium tabular-nums text-foreground">{clockFace(left)}</span>
            </p>
          ) : null}
          {queued && answer.paused ? <p className="text-sm text-text-secondary">The line is paused for a moment. You keep your place.</p> : null}
          {queued && answer.soldOut ? <p className="text-sm text-text-secondary">Tickets are sold out right now. If any come back on sale, the line moves on.</p> : null}
          {room.message ? <p className="w-full whitespace-pre-line break-words rounded-xl border border-border bg-surface-subtle px-4 py-3 text-left text-sm text-foreground">{room.message}</p> : null}
          {problem ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">We&apos;ve lost the connection. We&apos;re trying again, and you keep your place.</p> : null}
          {answer?.state === "in" ? (
            <Button className="h-11 w-full hover:opacity-90" style={accentStyle} onClick={line.go}>Choose Tickets</Button>
          ) : answer?.state === "over" ? (
            <Button className="h-11 w-full hover:opacity-90" style={accentStyle} disabled={busy} onClick={line.rejoin}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Join The Line Again
            </Button>
          ) : queued ? (
            <Button variant="outline" onClick={line.leave}>Leave The Line</Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// The time a buyer has left, at the top of checkout. It never ends an order that is already being placed.
export function TurnClock({ endsOn, busy, onEnd }) {
  const left = useCountdown(endsOn, busy ? undefined : onEnd);
  return (
    <p className="flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-subtle px-3 py-2 text-xs text-text-secondary">
      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
      Time left to buy <span className="font-medium tabular-nums text-foreground">{clockFace(left)}</span>
    </p>
  );
}
