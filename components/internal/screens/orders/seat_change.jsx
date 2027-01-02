"use client";

import React, { useEffect, useEffectEvent, useState } from "react";
import { Armchair, ArrowRight, CreditCard, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@geiger/ui/button";
import { Checkbox } from "@geiger/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { SeatPicker } from "@/components/internal/screens/events/seat_picker";
import { setLineToken } from "@/lib/events/line_token";
import { moneyText } from "@/lib/orders/money";
import { portalFetch, portalPostJson, portalUrl } from "@/lib/portal/portal_fetch";
import { cn } from "@/lib/utils";
import { MAX_SEAT_MOVES } from "@/lib/seating/seat_change";
import { releaseSeats } from "@/lib/supabase/seating";

const seatsText = (n) => (n === 1 ? "Seat" : `${n} Seats`);

const CHEAPER = {
  no: "You can move to seats at the same price or higher.",
  keep: "You can move to a cheaper seat, but the difference isn't refunded.",
  refund: "If you move to a cheaper seat, the difference goes back to the card that paid.",
};

function ChooseSeats({ seats, chosen, onToggle }) {
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-surface-subtle">
      {seats.map((seat) => (
        <li key={seat.id}>
          <label className="flex cursor-pointer items-center gap-3 px-4 py-3 text-sm text-foreground">
            <Checkbox checked={chosen.includes(seat.id)} disabled={!chosen.includes(seat.id) && chosen.length >= MAX_SEAT_MOVES} onCheckedChange={() => onToggle(seat.id)} />
            {seat.label}
          </label>
        </li>
      ))}
    </ul>
  );
}

function Review({ quote }) {
  const { moves, amount, giveBack, tax, currency } = quote;
  return (
    <div className="space-y-4 text-sm">
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface-subtle">
        {moves.map((move) => (
          <li key={move.to} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
            <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-foreground">
              <span className="text-text-secondary">{move.from}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-text-secondary" aria-label="to" />
              <span className="font-medium">{move.to}</span>
            </span>
            <span className="tabular-nums text-text-secondary">
              {move.ticket} · {move.diff > 0 ? `+${moneyText(move.diff, currency)}` : move.diff < 0 ? `−${moneyText(-move.diff, currency)}` : "No extra cost"}
            </span>
          </li>
        ))}
      </ul>
      {tax > 0 ? (
        <div className="flex justify-between text-text-secondary">
          <span>Tax</span>
          <span className="tabular-nums">{moneyText(tax, currency)}</span>
        </div>
      ) : null}
      <div className="flex justify-between text-base font-semibold text-foreground">
        <span>{giveBack > 0 ? "Back to the card that paid" : "To pay now"}</span>
        <span className="tabular-nums">{moneyText(giveBack > 0 ? giveBack : amount, currency)}</span>
      </div>
      <p className="text-text-secondary">Your old seats go back on sale as soon as the change is made. Your ticket code stays the same.</p>
    </div>
  );
}

function SeatChangeDialog({ orderId, options, onClose, onDone }) {
  const { seats, event, cheaper } = options;
  const [step, setStep] = useState(seats.length > 1 ? "which" : "pick");
  const [chosen, setChosen] = useState(seats.length > 1 ? [] : [seats[0].id]);
  const [picked, setPicked] = useState(null);
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const count = chosen.length;

  const close = () => {
    if (busy) return;
    if (picked?.seatIds.length) releaseSeats(event.id, picked.token);
    onClose();
  };
  const toggle = (id) => {
    setChosen((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    if (picked?.seatIds.length) releaseSeats(event.id, picked.token);
    setPicked(null);
  };
  const send = (body) => portalPostJson("/api/portal/seats", { orderId, assignmentIds: chosen, seatToken: picked.token, seatTickets: picked.seatTickets, ...body });

  const review = async () => {
    if (picked?.seatIds.length !== count) {
      toast.error(`Pick ${count} new ${count === 1 ? "seat" : "seats"}.`);
      return;
    }
    setBusy(true);
    const { ok, data } = await send({ action: "quote" });
    setBusy(false);
    if (!ok) {
      toast.error(data?.error || "We couldn't price these seats. Please try again.");
      return;
    }
    setQuote(data);
    setStep("review");
  };

  const change = async () => {
    setBusy(true);
    const { ok, data } = await send({ action: "change", shownAmount: quote.amount, returnUrl: `${window.location.origin}${portalUrl(`/members?tab=orders&order=${orderId}`)}` });
    if (ok && data.url) {
      window.location.href = data.url;
      return;
    }
    setBusy(false);
    if (!ok) {
      toast.error(data?.error || "We couldn't change your seats. Please try again.");
      setStep("pick");
      return;
    }
    if (data.refund === "failed") toast.warning("Your seats are changed, but the refund couldn't be sent. Please contact the organiser.");
    else toast.success("Your seats are changed. We've emailed you the new ones.");
    onDone();
  };

  const TEXT = {
    which: ["Change Seats", `Choose the seats you want to change. ${CHEAPER[cheaper]}`],
    pick: [`Pick ${count === 1 ? "Your New Seat" : `${count} New Seats`}`, `${CHEAPER[cheaper]} Your own seats stay yours until the change is made.`],
    review: ["Check Your New Seats", "Nothing changes until you confirm."],
  };

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className={cn("flex max-h-[94dvh] flex-col overflow-hidden bg-background", step === "pick" ? "h-[94dvh] max-w-6xl" : "max-w-lg")}>
        <DialogHeader>
          <DialogTitle>{TEXT[step][0]}</DialogTitle>
          <DialogDescription>{TEXT[step][1]}</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {step === "which" ? <ChooseSeats seats={seats} chosen={chosen} onToggle={toggle} /> : null}
          {step === "pick" ? (
            <SeatPicker
              event={event}
              seating={event.seating}
              mode="map-first"
              seatsOnly
              tickets={event.tickets}
              requiredQty={count}
              initialParty={count}
              initialSelection={picked}
              onChange={setPicked}
              onConfirm={review}
              confirmLabel={busy ? "Checking…" : "Check The Price"}
              onBack={seats.length > 1 ? () => !busy && setStep("which") : undefined}
            />
          ) : null}
          {step === "review" && quote ? <Review quote={quote} /> : null}
        </div>
        {step === "pick" ? null : (
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => (step === "review" ? setStep("pick") : close())}>
              {step === "review" ? "Back" : "Cancel"}
            </Button>
            {step === "which" ? (
              <Button disabled={!count} onClick={() => setStep("pick")}>
                {count ? `Pick New Seats (${count})` : "Pick New Seats"}
              </Button>
            ) : (
              <Button disabled={busy} onClick={change}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : quote?.amount > 0 ? <CreditCard className="h-4 w-4" /> : null}
                {quote?.amount > 0 ? `Pay ${moneyText(quote.amount, quote.currency)}` : `Change ${seatsText(count)}`}
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

const CHECK_MS = 2_000;
const CHECKS = 30;
const paidChange = () => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("seatChange") || "");

// Back from paying: Stripe tells the server a moment later, so this waits for the seats to move and says how it went.
function useSettling(orderId, onSettled) {
  const [change, setChange] = useState(paidChange);
  const [late, setLate] = useState(false);
  const settled = useEffectEvent(onSettled);

  useEffect(() => {
    if (!change) return undefined;
    let timer;
    let alive = true;
    const finish = (status) => {
      const url = new URL(window.location.href);
      url.searchParams.delete("seatChange");
      window.history.replaceState(window.history.state, "", url);
      setChange("");
      settled(status);
    };
    const check = async (left) => {
      const res = await portalFetch(`/api/portal/seats?orderId=${encodeURIComponent(orderId)}&change=${encodeURIComponent(change)}`).catch(() => null);
      const data = res?.ok ? await res.json().catch(() => null) : null;
      if (!alive) return;
      if (res?.status === 404 || res?.status === 400) return void setChange("");
      if (data?.status === "done" || data?.status === "failed") return void finish(data.status);
      if (left > 0) timer = setTimeout(() => check(left - 1), CHECK_MS);
      else setLate(true);
    };
    check(CHECKS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [change, orderId]);

  return { settling: Boolean(change), late };
}

// The buyer's way to other seats, on an order whose organiser allows it. Shows nothing when there is nothing to offer or explain.
export function SeatChange({ orderId, className, onChanged }) {
  const [options, setOptions] = useState(null);
  const [open, setOpen] = useState(false);
  const [opening, setOpening] = useState(false);
  const [version, setVersion] = useState(0);
  const { settling, late } = useSettling(orderId, (status) => {
    if (status === "done") toast.success("Your seats are changed. We've emailed you the new ones.");
    else toast.error("We couldn't change your seats, so your payment is on its way back. Your ticket still works with the seats you had.");
    setVersion((v) => v + 1);
    onChanged?.();
  });

  useEffect(() => {
    let alive = true;
    portalFetch(`/api/portal/seats?orderId=${encodeURIComponent(orderId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((data) => alive && setOptions(data));
    return () => {
      alive = false;
    };
  }, [orderId, version]);

  // While the sale has a waiting room, the browser needs a pass before it may hold seats.
  const start = async () => {
    if (options.needsPass) {
      setOpening(true);
      const { ok, data } = await portalPostJson("/api/portal/seats", { orderId, action: "open" });
      setOpening(false);
      if (!ok) {
        toast.error(data?.error || "We couldn't open the seat map. Please try again.");
        return;
      }
      setLineToken(data.pass);
    }
    setOpen(true);
  };

  if (settling) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-text-secondary">
        {late ? null : <Loader2 className="h-4 w-4 shrink-0 animate-spin" />}
        {late ? "Your payment went through, but moving your seats is taking longer than usual. We'll email you as soon as it's done." : "Payment received. Moving your seats…"}
      </p>
    );
  }
  if (!options) return null;
  if (!options.allowed) return options.reason ? <p className="text-xs text-text-secondary">{options.reason}</p> : null;
  return (
    <>
      <Button type="button" variant="outline" className={className} disabled={opening} onClick={start}>
        {opening ? <Loader2 className="h-4 w-4 animate-spin" /> : <Armchair className="h-4 w-4" />} Change Seats
      </Button>
      {open ? (
        <SeatChangeDialog
          orderId={orderId}
          options={options}
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            setVersion((v) => v + 1);
            onChanged?.();
          }}
        />
      ) : null}
    </>
  );
}
