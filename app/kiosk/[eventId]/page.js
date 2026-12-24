"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import {
  Armchair,
  ScanLine,
  UserPlus,
  Ticket,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Search,
  LogOut,
  WifiOff,
} from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { IconInput } from "@/components/internal/shared/icon_input";
import { Field } from "@/components/internal/shared/screen_kit";
import { cn } from "@/lib/utils";
import { getEvent } from "@/lib/supabase/events";
import { registerForEvent } from "@/lib/supabase/registrations";
import { sellAtDoor } from "@/lib/checkin/door_sale";
import { blockedMessage, rowKey, scanQuery } from "@/lib/checkin/scan";
import { useCheckinEngine } from "@/lib/checkin/offline/use_checkin_engine";
import { useCheckinServiceWorker } from "@/lib/checkin/offline/sw_client";
import { AccessGate } from "@/components/checkin_routes/access_gate";
import { QrScanner } from "@/components/checkin_routes/qr_scanner";
import { OfflineBanner } from "@/components/checkin_routes/offline_banner";

const currency = (n) => `$${Number(n || 0).toLocaleString("en-US")}`;

const AMBER_ALERT =
  "rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-800 dark:text-amber-200";

const DONE_MS = 4000;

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

function CheckinAction({ engine, status, role, onDone, onBack }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [paused, setPaused] = useState(false);
  const [msg, setMsg] = useState("");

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
    else if (res.kind === "already") setMsg(alreadyIn(row, false));
    else if (res.kind === "capacity") setMsg("The venue is at capacity right now. Please see staff.");
    else setMsg("Couldn't check in — please see staff.");
  };

  const run = async (text) => {
    const raw = (text ?? query).trim();
    if (!raw) return;
    const { id } = scanQuery(raw);
    setSearching(true);
    const res = await engine.resolveScan(raw);
    setSearching(false);
    setResults(res.rows || []);
    const exact = res.row;
    if (exact && !exact.admissible) setMsg(`${blockedMessage(exact.status.toLowerCase())}. Please see staff.`);
    else if (exact && !exact.checkedIn) admit(exact, "self");
    else if (exact?.checkedIn) setMsg(alreadyIn(exact, !!id));
    else if (res.unavailable) setMsg("Check-in is offline right now — please see staff.");
    else if (!res.rows?.length || id) setMsg("No match — try your name or see staff.");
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
      <QrScanner onDecode={onScan} paused={paused} />
      {msg ? <p className={AMBER_ALERT}>{msg}</p> : null}
      <form onSubmit={(e) => { e.preventDefault(); run(); }} className="flex gap-2">
        <IconInput icon={Search} wrapperClassName="flex-1" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or ticket #" className="h-11 bg-surface-card" />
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
            <Button className="h-10 bg-primary text-primary-foreground hover:bg-primary/90" onClick={() => admit(r, "self")}>Check in</Button>
          )}
        </div>
      ))}
    </div>
  );
}

function RegisterAction({ eventId, engine, role, onDone, onBack }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async () => {
    if (!name.trim()) return setErr("Enter your name.");
    setBusy(true);
    setErr("");
    const res = await registerForEvent({ eventId, name, email, source: "Kiosk" });
    if (!res?.ok) {
      setBusy(false);
      return setErr(res?.full ? "This event is full." : "Couldn't register — see staff.");
    }
    const status = res.registration?.status;
    if (res.registration?.id && status === "Confirmed") {
      await engine.admit(
        { registrationId: res.registration.id, name },
        { method: "kiosk", staff: role?.name || null, trustUnknown: true },
      );
    }
    setBusy(false);
    if (status === "Confirmed") onDone(`You're registered, ${name.split(" ")[0]}!`, "And checked in. Enjoy the event.");
    else onDone(`You're registered, ${name.split(" ")[0]}!`, status === "Waitlisted" ? "You're on the waitlist. Please see staff." : "Your registration needs approval. Please see staff.");
  };

  return (
    <div className="mx-auto w-full max-w-md space-y-4 px-4 py-6">
      <BackBtn onBack={onBack} />
      <h2 className="text-xl font-semibold text-foreground">Register on the spot</h2>
      <Field label="Full name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="h-11" autoFocus /></Field>
      <Field label="Email" hint="For your ticket & updates (optional)."><Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@email.com" className="h-11" /></Field>
      {err ? <p className={AMBER_ALERT}>{err}</p> : null}
      <Button className="h-12 w-full bg-primary text-base text-primary-foreground hover:bg-primary/90" disabled={busy} onClick={submit}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {busy ? "Registering…" : "Register & check in"}
      </Button>
    </div>
  );
}

function BuyAction({ eventId, code, engine, role, event, onDone, onBack }) {
  const tickets = useMemo(() => {
    const list = Array.isArray(event?.tickets) ? event.tickets : [];
    const mapped = list.filter((t) => t && (t.name || t.id)).map((t) => ({ id: t.id ?? null, name: t.name || "Ticket", price: Number(t.price) || 0 }));
    return mapped.length ? mapped : [{ id: null, name: "General Admission", price: 0 }];
  }, [event]);
  // The kiosk takes no payment, so priced tickets are listed but sent to staff.
  const [idx, setIdx] = useState(() => tickets.findIndex((t) => !t.price));
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ticket = tickets[idx];

  const submit = async () => {
    if (!name.trim()) return setErr("Enter your name.");
    setBusy(true);
    setErr("");
    const res = await sellAtDoor({ eventId, code, ticketId: ticket.id, name, email });
    if (!res.ok) {
      setBusy(false);
      return setErr(res.error);
    }
    await engine.admit(
      { orderId: res.orderId, name: name || "Guest" },
      { method: "kiosk", staff: role?.name || null, trustUnknown: true },
    );
    setBusy(false);
    onDone(`Enjoy, ${name.split(" ")[0]}!`, `${ticket.name} — you're in.`);
  };

  return (
    <div className="mx-auto w-full max-w-md space-y-4 px-4 py-6">
      <BackBtn onBack={onBack} />
      <h2 className="text-xl font-semibold text-foreground">Get a ticket</h2>
      <div className="grid gap-2">
        {tickets.map((t, i) => (
          <button key={t.id || t.name} type="button" onClick={() => setIdx(i)} aria-pressed={i === idx} disabled={t.price > 0}
            className={cn("disabled:opacity-60 flex items-center justify-between rounded-xl border px-4 py-3 text-left transition-colors", i === idx ? "border-primary bg-primary/10" : "border-border bg-surface-card")}>
            <span className="text-sm font-medium text-foreground">{t.name}</span>
            <span className="text-sm tabular-nums text-text-secondary">{t.price ? `${currency(t.price)} · buy from staff` : "Free"}</span>
          </button>
        ))}
      </div>
      {ticket ? (
        <>
          <Field label="Full name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="h-11" /></Field>
          <Field label="Email"><Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@email.com" className="h-11" /></Field>
          {err ? <p className={AMBER_ALERT}>{err}</p> : null}
          <Button className="h-12 w-full bg-primary text-base text-primary-foreground hover:bg-primary/90" disabled={busy} onClick={submit}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {busy ? "Processing…" : "Get ticket"}
          </Button>
        </>
      ) : (
        <p className={AMBER_ALERT}>Tickets for this event are sold by staff. Please ask at the desk.</p>
      )}
    </div>
  );
}

function BackBtn({ onBack }) {
  return (
    <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-medium text-text-secondary transition-colors hover:text-foreground">
      <ArrowLeft className="h-3.5 w-3.5" /> Back
    </button>
  );
}

function Kiosk({ eventId, code, role, exit, event }) {
  const { engine, status } = useCheckinEngine({ eventId, code, role, route: "kiosk" });
  const [view, setView] = useState("idle");
  const [done, setDone] = useState(null);

  const finish = (title, message, seat = "") => {
    setDone({ title, message, seat });
    setView("done");
  };
  const toIdle = () => {
    setDone(null);
    setView("idle");
  };

  if (view === "done" && done) return <Done title={done.title} message={done.message} seat={done.seat} onDone={toIdle} />;

  if (view === "idle") {
    return (
      <button type="button" onClick={() => setView("menu")} className="flex min-h-[100dvh] w-full flex-col items-center justify-center gap-6 bg-background px-6 text-center text-foreground">
        <div className="flex h-20 w-20 items-center justify-center rounded-3xl border border-border bg-surface-subtle text-primary">
          <ScanLine className="h-10 w-10" />
        </div>
        <div className="space-y-2">
          <p className="text-3xl font-semibold text-foreground">{event?.name || status.eventMeta?.name || "Welcome"}</p>
          <p className="text-lg text-text-secondary">Tap anywhere to begin</p>
        </div>
      </button>
    );
  }

  if (view === "menu") {
    // Registering and buying create records on the server, so only check-in works without a connection.
    const actions = [
      { key: "checkin", label: "Check in", desc: "Already have a ticket", icon: ScanLine },
      { key: "register", label: "Register", desc: "Sign up on the spot", icon: UserPlus, needsNetwork: true },
      { key: "buy", label: "Get a ticket", desc: "Free tickets here, paid ones from staff", icon: Ticket, needsNetwork: true },
    ];
    return (
      <div className="flex min-h-[100dvh] flex-col bg-background px-6 py-8 text-foreground">
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-5">
          <div className="mb-1 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-2xl font-semibold">{event?.name || status.eventMeta?.name || "Kiosk"}</h1>
              <p className="text-sm text-text-secondary">Choose how you&apos;d like to continue</p>
            </div>
            <Button
              variant="outline"
              size="icon"
              onClick={exit}
              aria-label="Exit kiosk"
              title="Exit kiosk"
              className="shrink-0 rounded-full border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
          {actions.map((a) => {
            const off = a.needsNetwork && !status.online;
            return (
              <button key={a.key} type="button" onClick={() => setView(a.key)} disabled={off}
                className="flex items-center gap-4 rounded-2xl border border-border bg-surface-subtle p-5 text-left transition-all hover:border-border-strong hover:bg-surface-hover active:scale-[0.99] disabled:pointer-events-none disabled:opacity-50">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-card text-primary">
                  {off ? <WifiOff className="h-6 w-6" /> : <a.icon className="h-6 w-6" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-lg font-semibold text-foreground">{a.label}</p>
                  <p className="text-sm text-text-secondary">{off ? "Needs a connection — please see staff" : a.desc}</p>
                </div>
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
      {view === "checkin" ? <CheckinAction engine={engine} status={status} role={role} onDone={finish} onBack={back} /> : null}
      {view === "register" ? <RegisterAction eventId={eventId} engine={engine} role={role} onDone={finish} onBack={back} /> : null}
      {view === "buy" ? <BuyAction eventId={eventId} code={code} engine={engine} role={role} event={event} onDone={finish} onBack={back} /> : null}
    </div>
  );
}

export default function KioskPage() {
  const params = useParams();
  const eventId = Array.isArray(params?.eventId) ? params.eventId[0] : params?.eventId;
  const [event, setEvent] = useState(null);
  useCheckinServiceWorker("kiosk");

  useEffect(() => {
    let alive = true;
    getEvent(eventId).then((row) => alive && setEvent(row));
    return () => {
      alive = false;
    };
  }, [eventId]);

  return (
    <AccessGate eventId={eventId} title="Kiosk setup" subtitle="Enter the kiosk access code to start kiosk mode." require="canScan" codeType="kiosk">
      {({ code, role, exit }) => <Kiosk eventId={eventId} code={code} role={role} exit={exit} event={event} />}
    </AccessGate>
  );
}
