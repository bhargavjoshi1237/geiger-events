"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, Loader2 } from "lucide-react";
import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@geiger/ui/dialog";

import { formatDate } from "@/components/internal/screens/events/sample_data";
import { PayForm } from "@/components/internal/screens/events/public_page/checkout/pay_form";
import { returningPayment } from "@/components/internal/screens/events/public_page/checkout/gateway_payment";
import { dropPaymentFromAddress, keepPaymentInAddress } from "@/components/internal/screens/events/public_page/checkout/payment_address";
import { verifyPayment } from "@/components/internal/screens/events/public_page/checkout/verify_payment";
import { venueLine } from "@/components/internal/screens/events/public_page/hero";
import { usePageTheme } from "@/components/internal/screens/events/public_page/use_page_theme";
import { cn } from "@/lib/utils";
import { changePlace, readPlace } from "@/lib/waitlist/client";
import { statusCopy } from "@/lib/waitlist/status_copy";

const POLL_MS = 5_000;

// The address of this page without what a payment added to it.
function ownAddress(token) {
  const url = new URL(window.location.href);
  url.search = `?t=${encodeURIComponent(token)}`;
  url.hash = "";
  return url.toString();
}

function usePlace(token) {
  const [place, setPlace] = useState(null);
  const reload = useCallback(async () => {
    const next = await readPlace(token);
    // Once the page has something to show, a failed refresh keeps it.
    setPlace((now) => (next.ok || !now?.ok ? next : now));
    return next;
  }, [token]);

  useEffect(() => {
    let alive = true;
    readPlace(token).then((next) => alive && setPlace(next));
    return () => {
      alive = false;
    };
  }, [token]);

  const settling = place?.state === "taking";
  useEffect(() => {
    if (!settling) return undefined;
    const timer = setInterval(reload, POLL_MS);
    return () => clearInterval(timer);
  }, [settling, reload]);

  return [place, setPlace, reload];
}

function Facts({ rows }) {
  return (
    <dl className="divide-y divide-border rounded-xl border border-border bg-surface-subtle px-4">
      {rows
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 py-3 text-sm">
            <dt className="shrink-0 text-text-secondary">{label}</dt>
            <dd className="min-w-0 text-right font-medium text-foreground">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function Centered({ children }) {
  return <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">{children}</div>;
}

// A guest's own page: where they are in line, their card hold, and the place they've been offered.
export function WaitlistPage({ eventId, token, event }) {
  const { accent, themed, wrapperStyle, fontClass, webfonts, fontFaceCss } = usePageTheme({ design: event?.pageDesign, live: false });
  const accentStyle = { backgroundColor: accent.color, color: accent.text };
  const [place, setPlace, reload] = usePlace(token);
  const [payment, setPayment] = useState(null);
  const [busy, setBusy] = useState("");
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState("");
  // A payment that may have gone through: nothing else is offered until the server knows.
  const [unsettled, setUnsettled] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const asked = useRef(false);

  // Shows what the server made of a payment.
  const settle = useCallback(
    async (result, { sessionId, pay }) => {
      setUnsettled(result.retry ? { sessionId, pay } : null);
      setProblem(result.ok ? "" : result.error || "We couldn't confirm your payment. Please refresh the page.");
      if (!result.retry) dropPaymentFromAddress();
      setPayment(null);
      await reload();
    },
    [reload],
  );

  const check = useCallback(
    async (payment) => {
      setChecking(true);
      const result = await verifyPayment(payment.sessionId, payment.pay);
      await settle(result, payment);
      if (!result.retry) window.history.replaceState({}, "", ownAddress(token));
      setChecking(false);
    },
    [settle, token],
  );

  // Back from a payment page of its own, or reloaded while paying: check that payment before offering another.
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    const query = new URLSearchParams(window.location.search);
    const sessionId = query.get("session_id");
    if (sessionId) {
      returningPayment(query).then((open) => {
        if (open) setPayment({ ...open, action: open.form.waits ? "hold" : "claim" });
        else check({ sessionId, pay: query.get("pay") });
      });
    } else if (query.get("canceled")) {
      window.history.replaceState({}, "", ownAddress(token));
    }
  }, [check, token]);

  const act = async (action, { inPage = true } = {}) => {
    setBusy(action);
    setProblem("");
    const res = await changePlace(token, action, { returnUrl: ownAddress(token), inPage });
    if (res.url) {
      window.location.assign(res.url);
      return;
    }
    setBusy("");
    if (res.payment) setPayment({ ...res.payment, paypal: res.paypal || null, action });
    else if (res.ok) setPlace(res);
    else {
      setProblem(res.error || "Something went wrong. Please try again.");
      reload();
    }
  };

  // A place can be paid for with its card form or with PayPal beside it; the handlers are told which one was `used`.
  const instead = (used) => (used === payment ? payment.paypal : payment);

  const failPayment = async ({ declined }, used) => {
    if (!declined) {
      const result = await verifyPayment(used.sessionId, used.pay, { keepOpen: true, instead: instead(used) });
      if (result.ok || result.paid || result.retry) {
        await settle(result, used);
        return true;
      }
    }
    dropPaymentFromAddress();
    return false;
  };

  const leave = async () => {
    await act("leave");
    setLeaving(false);
  };

  const back = (
    <Button asChild variant="outline" className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground">
      <Link href={`/e/${eventId}`}>
        <ArrowLeft className="h-4 w-4" /> Back To The Event
      </Link>
    </Button>
  );

  let body;
  if (!place || checking) {
    body = (
      <Centered>
        <LogoLoading size={72} label={checking ? "Checking your payment" : "Loading your place"} />
      </Centered>
    );
  } else if (!place.ok) {
    body = (
      <Centered>
        <h1 className="text-xl font-semibold text-foreground">{place.missing ? "We couldn't find your place" : "We couldn't load your place"}</h1>
        <p className="max-w-sm text-sm text-text-secondary">
          {place.missing ? "This link isn't valid any more. Join the waitlist again with the same email address and we'll send you a new one." : place.error}
        </p>
        {place.missing ? back : <Button onClick={() => window.location.reload()}>Try Again</Button>}
      </Centered>
    );
  } else {
    const copy = statusCopy(place, event);
    body = (
      <div className="space-y-6">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{copy.title}</h1>
          <p className="text-sm leading-6 text-text-secondary">{copy.text}</p>
        </div>

        {problem ? (
          <p role="alert" className="rounded-xl border border-border bg-surface-subtle px-4 py-3 text-sm text-destructive-text">
            {problem}
          </p>
        ) : null}

        <Facts rows={copy.facts} />

        {payment ? (
          <PayForm
            payment={payment}
            paypal={payment.paypal}
            hold={payment.action === "hold"}
            accent={accent}
            accentStyle={accentStyle}
            onLeave={keepPaymentInAddress}
            onStart={(_, used) => {
              keepPaymentInAddress(used);
              return "";
            }}
            onPaid={async (used) => settle(await verifyPayment(used.sessionId, used.pay, { instead: instead(used) }), used)}
            onFailed={failPayment}
            onUnavailable={() => {
              setPayment(null);
              act(payment.action, { inPage: false });
            }}
          >
            {({ paying }) => (
              <Button
                type="button"
                variant="outline"
                className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                disabled={paying}
                onClick={() => {
                  dropPaymentFromAddress();
                  setPayment(null);
                }}
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </Button>
            )}
          </PayForm>
        ) : unsettled ? (
          <Button style={accentStyle} className="hover:opacity-90" onClick={() => check(unsettled)}>
            Check Again
          </Button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {copy.action ? (
              <Button
                style={copy.action.main ? accentStyle : undefined}
                variant={copy.action.main ? undefined : "outline"}
                className={copy.action.main ? "hover:opacity-90" : "border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"}
                disabled={Boolean(busy)}
                onClick={() => act(copy.action.id)}
              >
                {busy === copy.action.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {copy.action.label}
              </Button>
            ) : null}
            {back}
            {copy.canLeave ? (
              <Button variant="ghost" className="text-muted-foreground hover:text-foreground" disabled={Boolean(busy)} onClick={() => setLeaving(true)}>
                Leave Waitlist
              </Button>
            ) : null}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={cn("min-h-[100dvh] bg-background text-foreground", themed ? "ev-themed" : fontClass)} style={wrapperStyle}>
      {webfonts.map((w) => (
        <link key={w.css} rel="stylesheet" href={w.css} precedence="default" />
      ))}
      {fontFaceCss ? <style dangerouslySetInnerHTML={{ __html: fontFaceCss }} /> : null}
      <main className="mx-auto w-full max-w-xl px-5 py-10 sm:py-16">
        {event ? (
          <div className="mb-8 flex items-center gap-3.5 border-b border-border pb-6">
            {event.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={event.coverUrl} alt="" className="h-14 w-14 shrink-0 rounded-lg border border-border object-cover" />
            ) : null}
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-foreground">{event.name}</p>
              <p className="truncate text-sm text-text-secondary">
                {[formatDate(event.date), event.venue ? venueLine(event) : ""].filter(Boolean).join(" · ")}
              </p>
            </div>
          </div>
        ) : null}
        {body}
      </main>

      <Dialog open={leaving} onOpenChange={setLeaving}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Leave the waitlist?</DialogTitle>
            <DialogDescription>
              You lose your place in line.{place?.state === "held" ? " Your card is let go and you won't be charged." : ""} To come back you&apos;d start again at the end.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLeaving(false)}>
              Stay
            </Button>
            <Button variant="destructive" disabled={busy === "leave"} onClick={leave}>
              {busy === "leave" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Leave Waitlist
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
