"use client";

import React, { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Armchair, Camera, CheckCircle2, ImageUp, Loader2, MapPin, Ticket } from "lucide-react";

import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Field } from "@/components/internal/shared/screen_kit";
import { QrScanner } from "@/components/checkin_routes/qr_scanner";
import { newClientId } from "@/lib/checkin/offline/device";
import { cleanNumber, guestCode, selfRefusal } from "@/lib/checkin/self_checkin";
import { seatFields } from "@/lib/seating/seat_fields";

const CHECK = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/checkin/self/check`;
const MAX_SIDE = 1600;

// The QR code in a picture of a ticket, read on this phone; the picture is never sent anywhere.
async function codeInPicture(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(data, width, height)?.data?.trim() || "";
}

function Shell({ children }) {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center bg-background px-4 py-10 text-foreground">
      <div className="w-full max-w-md space-y-5">{children}</div>
    </main>
  );
}

function Notice({ title, children }) {
  return (
    <Shell>
      <div className="space-y-2 pt-16 text-center">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm text-text-secondary">{children}</p>
      </div>
    </Shell>
  );
}

function Done({ result, page, onNext }) {
  const { seatLabel } = seatFields(result.seats);
  const { venue, address } = page.event;
  return (
    <Shell>
      <div className="space-y-5 pt-10 text-center">
        <CheckCircle2 className="mx-auto h-16 w-16 text-emerald-600 dark:text-emerald-400" />
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">{result.already ? "You're already checked in" : "You're in"}</h1>
          <p className="text-text-secondary">
            {result.name || "Your ticket"}
            {result.party > 1 ? `, for ${result.party} people` : ""}
          </p>
        </div>
        {result.paymentDue ? (
          <p className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-800 dark:text-amber-200">
            We don&apos;t have a payment on record for you yet. Please speak to a member of staff.
          </p>
        ) : null}
        {page.details && (seatLabel || venue || address) ? (
          <div className="space-y-3 rounded-2xl border border-border bg-surface-subtle p-5 text-left">
            {seatLabel ? (
              <p className="flex items-start gap-3">
                <Armchair className="mt-0.5 h-5 w-5 shrink-0 text-text-secondary" />
                <span className="min-w-0 break-words font-medium">{seatLabel}</span>
              </p>
            ) : null}
            {venue || address ? (
              <p className="flex items-start gap-3">
                <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-text-secondary" />
                <span className="min-w-0 break-words">
                  {venue ? <span className="block font-medium">{venue}</span> : null}
                  {address ? <span className="block text-sm text-text-secondary">{address}</span> : null}
                </span>
              </p>
            ) : null}
            <p className="text-sm text-text-secondary">Keep your ticket with you. Staff may ask to see it inside.</p>
          </div>
        ) : null}
        <Button variant="outline" className="h-11 border-border bg-transparent" onClick={onNext}>
          Check in another ticket
        </Button>
      </div>
    </Shell>
  );
}

export default function SelfCheckinPage() {
  const [poster, setPoster] = useState("");
  const [linked, setLinked] = useState(null);
  const [page, setPage] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [number, setNumber] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState(null);
  const fileRef = useRef(null);
  const working = useRef(false);

  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams(window.location.search);
    const k = params.get("k") || "";
    fetch(`${CHECK}?k=${encodeURIComponent(k)}`)
      .then((res) => res.json())
      .catch(() => ({ ok: false, reason: "failed" }))
      .then((data) => {
        if (!alive) return;
        setPoster(k);
        setLinked(guestCode(params.get("t"))?.ticket || null);
        setPage(data);
      });
    return () => {
      alive = false;
    };
  }, []);

  const checkIn = async (body) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMessage("");
    const answer = await fetch(CHECK, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ k: poster, client: newClientId(), ...body }),
    })
      .then((res) => res.json())
      .catch(() => null);
    working.current = false;
    setBusy(false);
    if (answer?.ok) {
      setScanning(false);
      setResult(answer);
    } else setMessage(answer ? selfRefusal(answer.reason) : "No connection. Check your signal and try again.");
  };

  const onCode = (text) => {
    const code = guestCode(text);
    if (code?.ticket) return checkIn({ ticket: code.ticket, code: String(text).slice(0, 400) });
    setMessage("That isn't the QR code on your ticket.");
  };

  const onPicture = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await codeInPicture(file).catch(() => "");
    if (text) onCode(text);
    else setMessage("We couldn't find a QR code in that picture. Try a sharper one, or scan it with the camera.");
  };

  const again = () => {
    setResult(null);
    setLinked(null);
    setNumber("");
    setEmail("");
    setMessage("");
  };

  if (!page) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background">
        <LogoLoading size={80} label="Loading" />
      </div>
    );
  }
  if (!page.ok) return <Notice title="Self check-in">{selfRefusal(page.reason)}</Notice>;
  if (page.closed) return <Notice title={page.event.name || "Self check-in"}>{selfRefusal(page.closed)}</Notice>;
  if (result) return <Done result={result} page={page} onNext={again} />;

  return (
    <Shell>
      <div className="space-y-1 text-center">
        <p className="text-sm text-text-secondary">{page.event.name}</p>
        <h1 className="text-2xl font-semibold">Check yourself in</h1>
      </div>

      {message ? (
        <p role="alert" className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-800 dark:text-amber-200">
          {message}
        </p>
      ) : null}

      {linked && !page.live ? (
        <Button className="h-12 w-full bg-primary text-base text-primary-foreground hover:bg-primary/90" disabled={busy} onClick={() => checkIn({ ticket: linked })}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Check in now
        </Button>
      ) : null}

      {scanning ? <QrScanner onDecode={onCode} paused={busy} /> : null}
      <div className="grid gap-2">
        {scanning ? null : (
          <Button variant={linked ? "outline" : "default"} className="h-12 w-full text-base" disabled={busy} onClick={() => setScanning(true)}>
            <Camera className="h-4 w-4" /> Scan my ticket
          </Button>
        )}
        <Button variant="outline" className="h-12 w-full border-border bg-transparent text-base" disabled={busy} onClick={() => fileRef.current?.click()}>
          <ImageUp className="h-4 w-4" /> Use a picture of my ticket
        </Button>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPicture} aria-label="Picture of your ticket" />
      </div>
      <p className="text-center text-xs text-text-tertiary">{page.live ? "Ticket on this phone? Open it in your account, take a new screenshot and pick it straight away. It stops working after a minute." : "Ticket on this phone? Take a screenshot of its QR code and pick that picture."}</p>

      {page.requireQr ? null : (
        <form
          className="space-y-3 rounded-2xl border border-border bg-surface-subtle p-4"
          onSubmit={(e) => {
            e.preventDefault();
            checkIn({ number, email });
          }}
        >
          <p className="text-sm font-medium">No QR code to hand?</p>
          <Field label="Ticket number" hint="The 8 letters and numbers on your ticket.">
            <Input value={number} onChange={(e) => setNumber(cleanNumber(e.target.value).slice(0, 8))} autoCapitalize="characters" autoComplete="off" className="h-11 bg-surface-card font-mono" required minLength={8} />
          </Field>
          <Field label="Email you booked with">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="h-11 bg-surface-card" required />
          </Field>
          <Button type="submit" variant="outline" className="h-11 w-full border-border" disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ticket className="h-4 w-4" />} Check in
          </Button>
        </form>
      )}
    </Shell>
  );
}
