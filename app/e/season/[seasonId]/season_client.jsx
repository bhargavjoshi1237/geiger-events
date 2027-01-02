"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Armchair, CheckCircle2, CreditCard, Loader2, XCircle } from "lucide-react";
import { toast } from "sonner";

import { Logo, LogoLoading } from "@geiger/ui";
import { Badge } from "@geiger/ui/badge";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";
import { Input } from "@geiger/ui/input";
import { SeatPicker } from "@/components/internal/screens/events/seat_picker";
import { Field } from "@/components/internal/shared/screen_kit";
import { cn } from "@/lib/utils";
import { postJson } from "@/lib/messaging/post_json";
import { moneyText } from "@/lib/orders/money";
import { getEventSeating } from "@/lib/supabase/seating";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
const seatsText = (n) => `${n} ${n === 1 ? "seat" : "seats"}`;

// The first event's map, with the season's own prices on it, and only the seats that are free at every event.
function seasonSource(season) {
  const send = (body) => postJson(`/api/e/season/${season.id}`, body);
  return {
    load: async (_id, { token }) => {
      const [seating, res] = await Promise.all([getEventSeating(season.mapEventId), send({ action: "taken", token })]);
      if (!seating || !res.taken) return null;
      return { ...seating, taken: new Set(res.taken), paint: season.map.paint };
    },
    hold: async (_id, seatIds, token) => {
      const res = await send({ action: "hold", token, seatIds });
      return res.held ? { ok: !res.rejected.length, held: res.held, rejected: res.rejected, expiresAt: res.expiresAt } : null;
    },
    release: (_id, token) => send({ action: "release", token }),
  };
}

const CHECK_MS = 2_000;
const CHECKS = 30;
const paidOrder = () => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("order") || "");

// Back from paying: Stripe tells the server a moment later, so this waits for the seats to be booked.
function useBooked(seasonId) {
  const [state, setState] = useState("");
  useEffect(() => {
    const order = paidOrder();
    if (!order) return undefined;
    let alive = true;
    let timer;
    const check = async (left) => {
      const res = await postJson(`/api/e/season/${seasonId}`, { action: "status", order });
      if (!alive) return;
      if (res.status === "missing") return;
      if (["done", "failed"].includes(res.status)) setState(res.status);
      else if (left > 0) {
        setState("booking");
        timer = setTimeout(() => check(left - 1), CHECK_MS);
      } else setState("late");
    };
    check(CHECKS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [seasonId]);
  return [state, setState];
}

const RESULT = {
  booking: { title: "Booking your seats", text: "Your payment went through. This takes a few seconds." },
  late: { title: "Still booking your seats", text: "Your payment went through, so please don't pay again. We'll email you as soon as your seats are booked." },
  done: { icon: CheckCircle2, title: "Your season ticket is booked", text: "We've emailed you the ticket for every event. They're also in your account." },
  failed: { icon: XCircle, title: "We couldn't book these seats", text: "One of them was taken at one of the events, so nothing was booked. Your payment is on its way back to your card." },
};

function Result({ state, onAgain }) {
  const { icon: Icon, title, text } = RESULT[state];
  return (
    <section className="flex flex-col items-center gap-4 rounded-xl border border-border bg-surface-subtle p-8 text-center" aria-live="polite">
      {Icon ? <Icon className="h-11 w-11 text-foreground" strokeWidth={1.5} aria-hidden="true" /> : <LogoLoading size={44} />}
      <div className="space-y-1.5">
        <h2 className="text-xl font-semibold text-foreground">{title}</h2>
        <p className="mx-auto max-w-md text-sm text-text-secondary">{text}</p>
      </div>
      {state === "done" ? <Button asChild><a href={`${BASE}/members`}>See My Tickets</a></Button> : null}
      {state === "failed" ? <Button onClick={onAgain}>Pick Other Seats</Button> : null}
    </section>
  );
}

function Line({ label, value, strong = false }) {
  return (
    <div className={cn("flex justify-between gap-4", strong ? "text-base font-semibold text-foreground" : "text-text-secondary")}>
      <span className="min-w-0 truncate">{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
}

function BuyDialog({ season, source, onClose, onDone }) {
  const [picked, setPicked] = useState(null);
  const [quote, setQuote] = useState(null);
  const [buyer, setBuyer] = useState({ name: "", email: "" });
  const [busy, setBusy] = useState(false);
  const count = picked?.seatIds.length || 0;
  const event = useMemo(
    () => ({ id: season.id, name: season.name, coverUrl: season.coverUrl, payments: { currency: season.currency }, seating: season.map.seating, tickets: season.map.tickets }),
    [season],
  );
  const send = (body) => postJson(`/api/e/season/${season.id}`, { token: picked.token, ...body });

  const close = () => {
    if (busy) return;
    if (count) send({ action: "release" });
    onClose();
  };
  const review = async () => {
    if (!count) {
      toast.error("Pick your seats first.");
      return;
    }
    setBusy(true);
    const res = await send({ action: "quote" });
    setBusy(false);
    if (res.error) toast.error(res.error);
    else setQuote(res);
  };
  const buy = async (e) => {
    e.preventDefault();
    setBusy(true);
    const res = await send({ action: "buy", ...buyer, shownTotal: quote.total, returnUrl: window.location.href });
    if (res.url) {
      window.location.href = res.url;
      return;
    }
    setBusy(false);
    if (res.done) onDone();
    else toast.error(res.error || "We couldn't book these seats. Please try again.");
  };

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className={cn("flex max-h-[94dvh] flex-col overflow-hidden bg-background", quote ? "max-w-lg" : "h-[94dvh] max-w-6xl")}>
        <DialogHeader>
          <DialogTitle>{quote ? "Check Your Season Ticket" : "Pick Your Seats"}</DialogTitle>
          <DialogDescription>
            {quote ? `${seatsText(count)} at ${quote.events.length} events.` : `The same seats are yours at all ${season.events.length} events. Prices are for the whole season.`}
          </DialogDescription>
        </DialogHeader>
        {quote ? (
          <form onSubmit={buy} className="flex min-h-0 flex-1 flex-col gap-4">
            <div className="-mx-1 min-h-0 flex-1 space-y-5 overflow-y-auto px-1">
              <div className="space-y-2 text-sm">
                {quote.events.map((e) => <Line key={e.id} label={`${e.name} · ${e.date}`} value={moneyText(e.amount, quote.currency)} />)}
                <div className="space-y-2 border-t border-border pt-3">
                  {quote.tax > 0 ? <Line label="Tax" value={moneyText(quote.tax, quote.currency)} /> : null}
                  <Line strong label="Total" value={moneyText(quote.total, quote.currency)} />
                  {quote.saved > 0 ? <p className="text-text-secondary">You save {moneyText(quote.saved, quote.currency)} compared with single tickets.</p> : null}
                </div>
              </div>
              <Field label="Name" htmlFor="season-name">
                <Input id="season-name" required autoComplete="name" maxLength={120} value={buyer.name} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} />
              </Field>
              <Field label="Email" hint="Your tickets go to this address." htmlFor="season-email">
                <Input id="season-email" type="email" required autoComplete="email" maxLength={254} value={buyer.email} onChange={(e) => setBuyer({ ...buyer, email: e.target.value })} />
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setQuote(null)}>Back</Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : quote.total > 0 ? <CreditCard className="h-4 w-4" /> : null}
                {quote.total > 0 ? `Pay ${moneyText(quote.total, quote.currency)}` : "Book My Seats"}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
            <SeatPicker
              event={event}
              seating={event.seating}
              mode="map-first"
              seatsOnly
              tickets={event.tickets}
              initialParty={Math.min(2, season.maxSeats)}
              initialSelection={picked}
              onChange={setPicked}
              onConfirm={review}
              confirmLabel={busy ? "Checking…" : "Check The Price"}
              source={source}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function SeasonClient({ season }) {
  const [state, setState] = useBooked(season.id);
  const [open, setOpen] = useState(false);
  const source = useMemo(() => (season.closed ? null : seasonSource(season)), [season]);
  const lowest = season.closed ? null : Math.min(...season.map.tickets.map((t) => t.price));

  const again = () => {
    window.history.replaceState(null, "", window.location.pathname);
    setState("");
    setOpen(!season.closed);
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background px-4 py-10 text-foreground">
      <main className="mx-auto w-full max-w-3xl flex-1 space-y-8">
        <header className="space-y-3">
          {/^https:\/\//i.test(season.coverUrl) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={season.coverUrl} alt="" className="aspect-[3/1] w-full rounded-xl border border-border object-cover" />
          ) : null}
          <Badge variant="neutral">Season ticket</Badge>
          <h1 className="text-3xl font-semibold tracking-tight">{season.name}</h1>
          {season.description ? <p className="whitespace-pre-line text-text-secondary">{season.description}</p> : null}
        </header>

        {state ? <Result state={state} onAgain={again} /> : (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-surface-subtle p-6">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-lg font-semibold">
                {season.closed || (Number.isFinite(lowest) ? `From ${moneyText(lowest, season.currency)} a seat` : "No seats are on sale right now")}
              </p>
              {season.closed ? null : (
                <p className="text-sm text-text-secondary">
                  One seat, the same at all {season.events.length} events.{season.percent > 0 ? ` You pay ${season.percent}% less than for single tickets.` : ""}
                </p>
              )}
            </div>
            {season.closed || !Number.isFinite(lowest) ? null : <Button size="lg" onClick={() => setOpen(true)}><Armchair className="h-4 w-4" /> Pick Seats</Button>}
          </section>
        )}

        {season.events.length ? (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Events in this season ticket</h2>
            <ol className="divide-y divide-border rounded-xl border border-border">
              {season.events.map((event) => (
                <li key={event.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                  <a href={`${BASE}/e/${event.id}`} className="font-medium hover:underline">{event.name}</a>
                  <span className="text-sm text-text-secondary">{[event.date, event.time, event.venue].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </main>
      <footer className="mx-auto mt-10 flex items-center gap-2 text-xs text-text-tertiary"><Logo size={14} /> Geiger Events</footer>
      {open && source ? <BuyDialog season={season} source={source} onClose={() => setOpen(false)} onDone={() => { setOpen(false); setState("done"); }} /> : null}
    </div>
  );
}
