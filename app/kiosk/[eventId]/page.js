"use client";

import React, { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import {
  Armchair,
  Camera,
  ScanLine,
  UserPlus,
  Ticket,
  ArrowLeft,
  CheckCircle2,
  IdCard,
  Loader2,
  Search,
  LogOut,
  WifiOff,
} from "lucide-react";

import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { IconInput } from "@/components/internal/shared/icon_input";
import { Field } from "@/components/internal/shared/screen_kit";
import { cn } from "@/lib/utils";
import { registerForEvent } from "@/lib/supabase/registrations";
import { refusal } from "@/lib/checkin/door_rules";
import { doorRequest, menuTotal, newSaleId, slotsFor, useDoorMenu } from "@/lib/checkin/door_sale";
import { blockedMessage, rowKey, scanQuery } from "@/lib/checkin/scan";
import { useCheckinEngine } from "@/lib/checkin/offline/use_checkin_engine";
import { useCheckinServiceWorker } from "@/lib/checkin/offline/sw_client";
import { AccessGate } from "@/components/checkin_routes/access_gate";
import { CardPayment } from "@/components/checkin_routes/card_payment";
import { StaffEvent } from "@/components/checkin_routes/staff_event";
import { QrScanner } from "@/components/checkin_routes/qr_scanner";
import { OfflineBanner } from "@/components/checkin_routes/offline_banner";
import { SlotSelect, TicketChoice } from "@/components/checkin_routes/ticket_choice";

const AMBER_ALERT =
  "rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-800 dark:text-amber-200";

const DONE_MS = 4000;
// A form someone walked away from is cleared, so the next guest doesn't see their details.
const AWAY_MS = 90_000;
const MIN_SEARCH = 3;
const firstName = (name) => name.trim().split(/\s+/)[0] || "guest";

function Done({ title, message, seat, onDone }) {
  const [drain, setDrain] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setDrain(true));
    const t = setTimeout(onDone, DONE_MS);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [onDone]);

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-5 bg-background px-6 text-center text-foreground">
      <div className="flex h-20 w-20 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="h-10 w-10" />
      </div>
      <div className="space-y-1">
        <p className="text-2xl font-semibold text-foreground">{title}</p>
        <p className="text-text-secondary">{message}</p>
      </div>
      {seat ? (
        <div className="flex max-w-md items-center gap-3 rounded-2xl border border-border bg-surface-subtle px-5 py-4 text-left">
          <Armchair className="h-6 w-6 shrink-0 text-text-secondary" />
          <div className="min-w-0">
            <p className="text-sm text-text-secondary">Where to sit</p>
            <p className="break-words text-lg font-semibold text-foreground">{seat}</p>
          </div>
        </div>
      ) : null}
      <Button className="h-12 bg-primary px-8 text-base text-primary-foreground hover:bg-primary/90" onClick={onDone}>
        Done
      </Button>
      <div
        aria-hidden="true"
        className="h-1 w-48 overflow-hidden rounded-full bg-surface-active"
      >
        <div
          className={cn(
            "h-full bg-primary transition-[width] ease-linear",
            drain ? `w-0 duration-[4000ms]` : "w-full duration-0",
          )}
        />
      </div>
    </div>
  );
}

// The kiosk is public, so a repeat visit shows the seat only to someone holding the ticket, not to a name search.
const alreadyIn = (row, hasTicket) =>
  `${row.name ? `${row.name} is` : "You are"} already checked in.${hasTicket && row.seatLabel ? ` Where to sit: ${row.seatLabel}` : ""}`;

function CheckinAction({ engine, status, role, camera, onDone, onBack }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [paused, setPaused] = useState(false);
  const [msg, setMsg] = useState("");
  const [useCamera, setUseCamera] = useState(camera);
  // A ticket number or a name can be read off a copy, so neither opens the door when codes refresh.
  const codeOnly = Boolean(status.eventMeta?.rules?.liveKey);

  const admit = async (row, method) => {
    const res = await engine.admit(row, { method, staff: role?.name || null });
    if (res.kind === "success") {
      onDone(
        `Welcome, ${row.name || "guest"}!`,
        res.paymentDue ? "You're checked in. We don't have a payment on record for you yet, so please speak to a member of staff." : "You're checked in. Enjoy the event.",
        row.seatLabel,
      );
    }
    else if (res.kind === "blocked") setMsg(`${blockedMessage(res.reason)}. Please see staff.`);
    else if (res.reason === "no_reentry") setMsg("This ticket was already used, and this event doesn't allow coming back in. Please see staff.");
    else if (res.kind === "already") setMsg(alreadyIn(row, false));
    else if (res.kind === "capacity") setMsg("The venue is full right now. Please see staff.");
    else setMsg("We couldn't check you in. Please see staff.");
  };

  const run = async (text) => {
    const raw = (text ?? query).trim();
    if (!raw) return;
    const { id } = scanQuery(raw);
    if (!id && codeOnly) return setMsg("Scan the QR code on your ticket, or see staff.");
    if (!id && raw.length < MIN_SEARCH) return setMsg(`Type at least ${MIN_SEARCH} letters of your name.`);
    setSearching(true);
    const res = await engine.resolveScan(raw);
    setSearching(false);
    if (res.codeProblem) {
      setResults([]);
      return setMsg("That code is out of date. Open the ticket in your account and scan the code there, or see staff.");
    }
    setResults(res.rows || []);
    const exact = res.row;
    // Only a ticket checks someone in by itself; a name has to be picked from the list.
    const byTicket = Boolean(exact) && (Boolean(id) || exact.ticketCode === raw.toUpperCase());
    if (byTicket && !exact.admissible) setMsg(`${blockedMessage(exact.status.toLowerCase())}. Please see staff.`);
    else if (byTicket && exact.checkedIn) setMsg(alreadyIn(exact, !!id));
    else if (byTicket) admit(exact, "self");
    else if (res.unavailable) setMsg("Check-in is offline right now. Please see staff.");
    else if (!res.rows?.length || id) setMsg("We couldn't find that ticket. Try your name, or see staff.");
    else setMsg("");
  };

  const onScan = (text) => {
    setPaused(true);
    setQuery(scanQuery(text).query);
    run(text).finally(() => setTimeout(() => setPaused(false), 1500));
  };

  return (
    <div className="mx-auto w-full max-w-md space-y-4 px-4 py-6">
      <BackBtn onBack={onBack} />
      <h2 className="text-xl font-semibold text-foreground">Check yourself in</h2>
      {!status.online ? <OfflineBanner status={status} className="rounded-lg border" /> : null}
      {useCamera ? (
        <QrScanner onDecode={onScan} paused={paused} />
      ) : (
        <div className="space-y-3">
          <p className="text-text-secondary">Hold your ticket&apos;s QR code under the scanner{codeOnly ? "." : ", or type your name."}</p>
          <Button type="button" variant="outline" className="h-11 border-border bg-transparent" onClick={() => setUseCamera(true)}>
            <Camera className="h-4 w-4" /> Use The Camera Instead
          </Button>
        </div>
      )}
      {msg ? <p role="status" className={AMBER_ALERT}>{msg}</p> : null}
      <form onSubmit={(e) => { e.preventDefault(); run(); }} className="flex gap-2">
        {/* A handheld scanner types the code and presses Enter, so the field has to be ready for it. */}
        <IconInput icon={Search} wrapperClassName="flex-1" value={query} autoFocus={!useCamera} onFocus={(e) => e.target.select()} onChange={(e) => setQuery(e.target.value)} placeholder={codeOnly ? "Ticket code" : "Name or ticket number"} aria-label={codeOnly ? "Ticket code" : "Name or ticket number"} className="h-11 bg-surface-card" />
        <Button type="submit" disabled={searching} className="h-11 bg-primary text-primary-foreground hover:bg-primary/90">
          {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Find"}
        </Button>
      </form>
      {results.map((r) => (
        <div key={rowKey(r)} className="flex items-center gap-3 rounded-xl border border-border bg-surface-subtle p-3.5">
          <span className="min-w-0 flex-1 truncate font-medium text-foreground">{r.name || "Guest"}</span>
          {!r.admissible ? (
            <span className="text-sm font-medium text-text-secondary">See staff</span>
          ) : r.checkedIn ? (
            <span className="text-sm font-medium text-emerald-700 dark:text-emerald-300">Checked in</span>
          ) : (
            <Button className="h-11 bg-primary text-primary-foreground hover:bg-primary/90" onClick={() => admit(r, "self")}>Check In</Button>
          )}
        </div>
      ))}
    </div>
  );
}

// Admits someone who registered or bought at this kiosk, and says honestly what happened.
async function admitHere(engine, row, role) {
  const res = await engine.admit(row, { method: "kiosk", staff: role?.name || null, trustUnknown: true });
  if (res.kind === "success") return "You're checked in. Enjoy the event.";
  return res.kind === "capacity" ? "The venue is full right now, so please see staff before you go in." : "Please see staff to be checked in.";
}

function RegisterAction({ eventId, code, engine, role, onDone, onBack }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setErr("Enter your name.");
    setBusy(true);
    setErr("");
    // The server checks this kiosk's code itself; without it a private or locked event refuses the sign-up.
    const res = await registerForEvent({ eventId, name, email, source: "Kiosk", staffCode: code });
    if (!res?.ok) {
      setBusy(false);
      return setErr(res?.full ? "This event is full. Please see staff." : res?.error || "We couldn't register you. Please see staff.");
    }
    const { id, status } = res.registration || {};
    const message =
      status === "Confirmed" && id
        ? await admitHere(engine, { registrationId: id, name }, role)
        : status === "Waitlisted"
          ? "The event is full, so you're on the waitlist. Please see staff."
          : "The organiser has to approve your registration. Please see staff.";
    setBusy(false);
    onDone(status === "Waitlisted" ? `Thanks, ${firstName(name)}` : `You're registered, ${firstName(name)}!`, message);
  };

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-md space-y-4 px-4 py-6">
      <BackBtn onBack={onBack} />
      <h2 className="text-xl font-semibold text-foreground">Register now</h2>
      <Field label="Full name"><Input value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} className="h-11" autoFocus /></Field>
      <Field label="Email" hint="Optional. For updates about this event."><Input type="email" value={email} maxLength={254} autoComplete="off" onChange={(e) => setEmail(e.target.value)} placeholder="name@email.com" className="h-11" /></Field>
      {err ? <p role="alert" className={AMBER_ALERT}>{err}</p> : null}
      <Button type="submit" className="h-12 w-full bg-primary text-base text-primary-foreground hover:bg-primary/90" disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Register
      </Button>
    </form>
  );
}

function BuyAction({ eventId, code, engine, role, online, onDone, onBack, onPaying }) {
  const { menu, error, money, reload } = useDoorMenu({ eventId, code, online });
  const [ticketId, setTicketId] = useState("");
  const [slotId, setSlotId] = useState("");
  const [saleId, setSaleId] = useState(newSaleId);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [payment, setPayment] = useState(null);

  const ticket = (menu?.tickets || []).find((t) => String(t.id) === ticketId) || null;
  const slots = slotsFor(menu, ticket);
  const slot = slots.find((s) => s.id === slotId) || null;
  const price = menuTotal(ticket, slot || slots[0], 1);
  const paid = (price?.total || 0) > 0;
  const canPay = !paid || (menu?.methods || []).some((m) => m.value === "online");

  const pay = (sale) => {
    setPayment(sale);
    onPaying(Boolean(sale));
  };
  const finish = async (order) => {
    const message = menu.autoCheckin ? await admitHere(engine, { orderId: order.orderId, name: order.name || "Guest" }, role) : "Your ticket is on its way by email. Please check in at the entrance.";
    onPaying(false);
    onDone(`You have a ticket, ${firstName(order.name || name)}!`, message);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (slots.length && !slot) return setErr("Choose an entry time.");
    setBusy(true);
    setErr("");
    const res = await doorRequest("sell", { eventId, code, saleId, ticketId: ticket.id, slotId: slot?.id || null, quantity: 1, method: "online", name, email, total: price.total });
    if (res.state === "sold") await finish(res);
    else if (res.state === "waiting") pay(res);
    else {
      setErr(res.error || "We couldn't sell this ticket. Please see staff.");
      if (res.stale || res.closed) reload();
    }
    setBusy(false);
  };

  const paymentDone = (res) => {
    if (res.state === "sold") return finish(res);
    pay(null);
    setSaleId(newSaleId());
    setErr(res.state === "cancelled" ? "The payment was cancelled. You haven't been charged." : `${res.error} Please see staff.`);
  };

  if (payment) {
    return (
      <div className="px-4 py-6">
        <CardPayment eventId={eventId} code={code} sale={payment} amount={money(payment.total)} test={menu?.test} kiosk onDone={paymentDone} />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-md space-y-4 px-4 py-6">
      <BackBtn onBack={onBack} />
      <h2 className="text-xl font-semibold text-foreground">Get a ticket</h2>
      {!menu ? (
        error ? (
          <p className={AMBER_ALERT}>{error}</p>
        ) : (
          <div className="flex justify-center py-12"><LogoLoading size={48} label="Loading tickets" /></div>
        )
      ) : (
        <>
          <TicketChoice menu={menu} money={money} value={ticketId} onChange={(id) => { setTicketId(id); setSlotId(""); setSaleId(newSaleId()); setErr(""); }} />
          {ticket && !canPay ? <p className={AMBER_ALERT}>This ticket is sold by staff. Please ask at the desk.</p> : null}
          {ticket && canPay ? (
            <>
              {slots.length ? <Field label="Entry time"><SlotSelect slots={slots} value={slotId} onChange={(id) => { setSlotId(id); setSaleId(newSaleId()); }} /></Field> : null}
              <Field label="Full name"><Input required value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} className="h-11" /></Field>
              <Field label="Email" hint="Your ticket is sent here."><Input required type="email" value={email} maxLength={254} autoComplete="off" onChange={(e) => setEmail(e.target.value)} placeholder="name@email.com" className="h-11" /></Field>
              {err ? <p role="alert" className={AMBER_ALERT}>{err}</p> : null}
              <Button type="submit" className="h-12 w-full bg-primary text-base text-primary-foreground hover:bg-primary/90" disabled={busy || !online}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {paid ? `Pay ${money(price.total)} By Card` : "Get Ticket"}
              </Button>
            </>
          ) : null}
        </>
      )}
    </form>
  );
}

function BackBtn({ onBack }) {
  return (
    <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-text-secondary transition-colors hover:text-foreground">
      <ArrowLeft className="h-3.5 w-3.5" /> Back
    </button>
  );
}

// Calls `onAway` after nobody has touched the screen for a while. Off while a payment is open.
function useAway(active, onAway) {
  const away = useRef(onAway);
  useEffect(() => {
    away.current = onAway;
  });
  useEffect(() => {
    if (!active) return undefined;
    let timer;
    const restart = () => {
      clearTimeout(timer);
      timer = setTimeout(() => away.current(), AWAY_MS);
    };
    restart();
    const events = ["pointerdown", "keydown"];
    events.forEach((name) => window.addEventListener(name, restart));
    return () => {
      clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, restart));
    };
  }, [active]);
}

function Kiosk({ eventId, code, role, exit, event }) {
  const { engine, status } = useCheckinEngine({ eventId, code, role, route: "kiosk" });
  const [view, setView] = useState("idle");
  const [done, setDone] = useState(null);
  const [paying, setPaying] = useState(false);

  // What the organiser allows here, saved on the device with the guest list.
  const rules = status.eventMeta?.rules;
  const kiosk = rules?.kiosk;
  const name = event?.name || status.eventMeta?.name || "Welcome";

  const finish = (title, message, seat = "") => {
    setDone({ title, message, seat });
    setView("done");
  };
  const toIdle = () => {
    setDone(null);
    setView("idle");
  };
  useAway(!["idle", "done"].includes(view) && !paying, toIdle);

  if (view === "done" && done) return <Done title={done.title} message={done.message} seat={done.seat} onDone={toIdle} />;

  if (kiosk && !kiosk.on) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-background px-6 text-center text-foreground">
        <p className="text-xl font-semibold">Kiosk mode is off for this event</p>
        <p className="max-w-sm text-sm text-text-secondary">Turn it on in Check-in, Kiosk Mode, then reload this page.</p>
        <Button variant="outline" className="border-border bg-transparent" onClick={exit}>Exit</Button>
      </div>
    );
  }

  if (view === "idle") {
    return (
      <button type="button" onClick={() => setView("menu")} className="flex min-h-[100dvh] w-full flex-col items-center justify-center gap-6 bg-background px-6 text-center text-foreground">
        <span className="flex h-20 w-20 items-center justify-center rounded-3xl border border-border bg-surface-subtle text-primary">
          <ScanLine className="h-10 w-10" />
        </span>
        <span className="space-y-2">
          <span className="block text-3xl font-semibold text-foreground">{name}</span>
          <span className="block text-lg text-text-secondary">{kiosk?.idleMessage || "Tap anywhere to begin"}</span>
        </span>
      </button>
    );
  }

  if (view === "menu") {
    // Registering and buying create records on the server, so only check-in works without a connection.
    const idNeeded = refusal(rules, { route: "kiosk", method: "self" }) === "check_id";
    const actions = [
      kiosk?.checkin && { key: "checkin", label: "Check in", desc: "I have a ticket", icon: ScanLine, blocked: idNeeded ? "Your ID has to be checked, so please go to staff" : "" },
      kiosk?.register && { key: "register", label: "Register", desc: "I haven't signed up yet", icon: UserPlus, needsNetwork: true },
      kiosk?.buy && { key: "buy", label: "Get a ticket", desc: "I don't have one yet", icon: Ticket, needsNetwork: true },
    ].filter(Boolean);
    return (
      <div className="flex min-h-[100dvh] flex-col bg-background px-6 py-8 text-foreground">
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-5">
          <div className="mb-1 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-2xl font-semibold">{name}</h1>
              <p className="text-sm text-text-secondary">What would you like to do?</p>
            </div>
            <Button
              variant="outline"
              size="icon"
              onClick={exit}
              aria-label="Exit kiosk"
              title="Exit kiosk"
              className="h-11 w-11 shrink-0 rounded-full border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
          {!kiosk ? (
            status.online ? <div className="flex justify-center py-8"><LogoLoading size={48} label="Loading the kiosk" /></div> : <p className={AMBER_ALERT}>This device needs a connection once before it can work as a kiosk.</p>
          ) : !actions.length ? (
            <p className={AMBER_ALERT}>Nothing is turned on for this kiosk. Please see staff.</p>
          ) : null}
          {actions.map((a) => {
            const offline = a.needsNetwork && !status.online;
            const off = offline || Boolean(a.blocked);
            const Icon = offline ? WifiOff : a.blocked ? IdCard : a.icon;
            return (
              <button key={a.key} type="button" onClick={() => setView(a.key)} disabled={off}
                className="flex items-center gap-4 rounded-2xl border border-border bg-surface-subtle p-5 text-left transition-all hover:border-border-strong hover:bg-surface-hover active:scale-[0.99] disabled:pointer-events-none disabled:opacity-60">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-card text-primary">
                  <Icon className="h-6 w-6" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-lg font-semibold text-foreground">{a.label}</span>
                  <span className="block text-sm text-text-secondary">{a.blocked || (offline ? "Needs a connection. Please see staff" : a.desc)}</span>
                </span>
              </button>
            );
          })}
        </div>
        <OfflineBanner status={status} onSync={() => engine.syncNow({ manual: true })} className="mx-auto mt-6 w-full max-w-md rounded-lg border" />
      </div>
    );
  }

  const back = () => setView("menu");
  return (
    <div className="min-h-[100dvh] bg-background">
      {view === "checkin" ? <CheckinAction engine={engine} status={status} role={role} camera={kiosk?.mode === "tablet"} onDone={finish} onBack={back} /> : null}
      {view === "register" ? <RegisterAction eventId={eventId} code={code} engine={engine} role={role} onDone={finish} onBack={back} /> : null}
      {view === "buy" ? <BuyAction eventId={eventId} code={code} engine={engine} role={role} online={status.online} onDone={finish} onBack={back} onPaying={setPaying} /> : null}
    </div>
  );
}

export default function KioskPage() {
  const params = useParams();
  const eventId = Array.isArray(params?.eventId) ? params.eventId[0] : params?.eventId;
  useCheckinServiceWorker("kiosk");

  return (
    <AccessGate eventId={eventId} title="Kiosk setup" subtitle="Enter the kiosk access code to start kiosk mode." require="canScan" codeType="kiosk">
      {({ code, role, exit }) => (
        <StaffEvent eventId={eventId} code={code}>
          {(event) => <Kiosk eventId={eventId} code={code} role={role} exit={exit} event={event} />}
        </StaffEvent>
      )}
    </AccessGate>
  );
}
