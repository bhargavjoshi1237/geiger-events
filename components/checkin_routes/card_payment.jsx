"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { doorRequest } from "@/lib/checkin/door_sale";
import { qrTicketSvg } from "@/lib/passes/qr_core";

const POLL_MS = 4000;
const KIOSK_LIMIT_MS = 5 * 60_000;

// The guest pays on Stripe's own page, opened from this code on their phone. The ticket exists only once the server has seen the payment.
// `onDone` gets { state: "sold", … }, { state: "cancelled" } or { state: "failed", error }.
export function CardPayment({ eventId, code, sale, amount, test = false, kiosk = false, onDone }) {
  const [processing, setProcessing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [note, setNote] = useState("");
  const settle = useRef(() => {});
  const finished = useRef(false);
  useEffect(() => {
    settle.current = (res) => {
      if (finished.current) return;
      if (res.state === "sold" || res.state === "cancelled" || res.state === "failed") {
        finished.current = true;
        onDone(res);
        return;
      }
      setProcessing(res.state === "processing");
      setNote(res.ok ? "" : res.error);
    };
  });

  const svg = useMemo(() => qrTicketSvg({ payload: sale.url, errorCorrection: "M", size: 232 }), [sale.url]);
  useEffect(() => {
    let alive = true;
    let timer;
    const started = Date.now();
    const check = async () => {
      // An abandoned kiosk frees itself. The server only cancels a payment that hasn't been made.
      const action = kiosk && Date.now() - started > KIOSK_LIMIT_MS ? "cancel" : "status";
      const res = await doorRequest(action, { eventId, code, sessionId: sale.sessionId });
      if (!alive) return;
      settle.current(res);
      if (!finished.current) timer = setTimeout(check, POLL_MS);
    };
    timer = setTimeout(check, POLL_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [eventId, code, sale.sessionId, kiosk]);

  const cancel = async () => {
    setCancelling(true);
    settle.current(await doorRequest("cancel", { eventId, code, sessionId: sale.sessionId }));
    setCancelling(false);
  };

  return (
    <div className="mx-auto max-w-sm space-y-5 pt-4 text-center">
      <div className="space-y-1">
        <p className="text-3xl font-semibold tabular-nums text-foreground">{amount}</p>
        <p className="text-sm text-text-secondary">{kiosk ? "Scan this with your phone's camera to pay by card. You have 5 minutes." : "Ask the guest to scan this with their phone's camera and pay by card."}</p>
        {test ? <p className="text-xs text-amber-700 dark:text-amber-300">Demo mode is on: no real money is taken.</p> : null}
      </div>
      <div className="mx-auto w-fit rounded-xl border border-border bg-white p-3 [&>svg]:block" role="img" aria-label="Payment code" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="flex items-center justify-center gap-2 text-sm text-text-secondary" aria-live="polite">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
        {processing ? "The bank is processing the payment…" : "Waiting for the payment…"}
      </p>
      {note ? <p className="text-sm text-amber-700 dark:text-amber-300">{note}</p> : null}
      <div className="flex flex-col gap-2">
        {kiosk ? null : (
          <Button asChild variant="outline" className="h-11 border-border bg-transparent">
            <a href={sale.url} target="_blank" rel="noreferrer">
              <ExternalLink className="h-4 w-4" /> Pay on this device
            </a>
          </Button>
        )}
        <Button variant="outline" className="h-11 border-border bg-transparent" disabled={cancelling || processing} onClick={cancel}>
          {cancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Cancel payment
        </Button>
      </div>
    </div>
  );
}

export default CardPayment;
