"use client";

import React, { useEffect, useMemo, useState } from "react";
import { WifiOff } from "lucide-react";
import { LogoLoading } from "@geiger/ui";

import { qrTicketSvg } from "@/lib/passes/qr_core";
import { codeNow, withClock } from "@/lib/portal/live_codes";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
// New codes are fetched while half an hour is left, and a failed try waits ten seconds.
const REFILL_AT = 60;
const RETRY_MS = 10_000;

// A ticket's code that refreshes every half minute. It is drawn on the phone from an hour of codes, so it keeps going without signal.
export function LiveTicketQr({ orderId, fallback }) {
  const [pack, setPack] = useState(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(0);

  useEffect(() => {
    let alive = true;
    let current = null;
    let tried = 0;
    const load = async () => {
      tried = Date.now();
      const data = await fetch(`${BASE}/api/portal/ticket/${orderId}/codes`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null);
      if (!alive) return;
      if (data) {
        current = data.live ? withClock(data, Date.now()) : data;
        setPack(current);
        setNow(Date.now());
      }
      setFailed(!data);
    };
    const tick = () => {
      const at = Date.now();
      setNow(at);
      const low = !current || (current.live && codeNow(current, at).left < REFILL_AT);
      if (low && at - tried > RETRY_MS) load();
    };
    load();
    const timer = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [orderId]);

  const shown = pack?.live ? codeNow(pack, now) : null;
  const code = shown?.code || "";
  const svg = useMemo(
    () => (code ? qrTicketSvg({ payload: code, errorCorrection: pack.look.errorCorrection, brandColor: pack.look.brandColor, showLogo: pack.look.showLogo, logoHref: `${BASE}/logo1.svg`, size: 240 }) : ""),
    [code, pack],
  );

  // The organiser turned refreshing codes off after this page was opened.
  if (pack && !pack.live) return fallback;
  if (!svg) {
    return (
      <div className="mx-auto flex h-[264px] w-full max-w-[264px] flex-col items-center justify-center gap-3 rounded-xl border border-border bg-surface-card p-4 text-center">
        {failed || pack ? (
          <>
            <WifiOff className="h-6 w-6 text-text-tertiary" />
            <p role="alert" className="text-sm text-text-secondary">We couldn&apos;t load your ticket code. Check your connection, or show staff your order number.</p>
          </>
        ) : (
          <LogoLoading size={40} label="Loading your ticket code" />
        )}
      </div>
    );
  }
  return (
    <div className="mx-auto w-full max-w-[264px] space-y-2">
      <div className="rounded-xl bg-white p-3 [&_svg]:block [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label="Ticket QR code" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="h-1 overflow-hidden rounded-full bg-surface-active" aria-hidden="true">
        <div className="h-full bg-primary transition-[width] duration-1000 ease-linear" style={{ width: `${(shown.secondsLeft * 1000 * 100) / pack.stepMs}%` }} />
      </div>
      <p className="text-center text-xs text-text-tertiary">This code changes every 30 seconds, so a screenshot won&apos;t get you in.</p>
    </div>
  );
}
