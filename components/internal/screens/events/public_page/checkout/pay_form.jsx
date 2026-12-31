"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { providerInfo } from "@geiger/pay";

import { submitPayment } from "./gateway_payment";
import { InPagePaymentLoading } from "./payment_loading";

// Payment code is only fetched once a buyer gets this far.
const form = (name) => dynamic(() => import("@geiger/pay/react/checkout").then((mod) => mod[name]), { ssr: false, loading: () => <InPagePaymentLoading /> });
const InPagePayment = form("InPagePayment");
const SquareForm = form("SquareForm");
const PaypalButtons = form("PaypalButtons");

const labelOf = (payment) => providerInfo(payment.provider || "stripe").label;

function ProviderForm({ payment, askName, nameOptional, accent, accentStyle, hold, onLeave, onUnavailable, children, ...events }) {
  const shared = { ...events, hold, accent: accent.color, accentStyle, children, onSubmit: (input) => submitPayment(payment, input) };
  if (payment.provider === "square") {
    return <SquareForm {...shared} form={payment.form} returnUrl={payment.returnUrl} askName={askName} nameOptional={nameOptional} onLeave={onLeave} />;
  }
  // PayPal already knows its buyer's name and email.
  if (payment.provider === "paypal") return <PaypalButtons {...shared} form={payment.form} onUnavailable={onUnavailable} />;
  return <InPagePayment {...shared} payment={payment} askName={askName} nameOptional={nameOptional} onUnavailable={onUnavailable} />;
}

// The payment form for whoever takes the money. `payment` is what the checkout API answered; null while it's being opened.
// `paypal` is a PayPal payment for the same order, offered beside it. The handlers are told which of the two they're about.
export function PayForm({ payment, paypal = null, accent, accentStyle, onStart, onPaid, onFailed, onLeave, onUnavailable, children, ...options }) {
  const [paying, setPaying] = useState(null);
  const [missing, setMissing] = useState(null);
  if (!payment) return <InPagePaymentLoading />;

  const eventsFor = (used) => ({
    onStart: async (buyer) => {
      setPaying(used.sessionId);
      const problem = await onStart(buyer, used);
      if (problem) setPaying(null);
      return problem;
    },
    onPaid: () => onPaid(used),
    onFailed: async (result) => {
      const movedOn = await onFailed(result, used);
      setPaying(null);
      return movedOn;
    },
    onLeave: () => onLeave?.(used),
  });
  const waitsFor = (used) => Boolean(paying) && paying !== used.sessionId;
  const area = (used) => ({ inert: waitsFor(used), className: waitsFor(used) ? "opacity-50" : undefined });
  const beside = paypal && missing !== paypal.sessionId ? paypal : null;
  const alone = payment.provider === "paypal";

  return (
    <div className="grid content-start gap-4">
      {beside ? (
        <>
          <div {...area(beside)}>
            <PaypalButtons {...eventsFor(beside)} beside form={beside.form} onSubmit={(input) => submitPayment(beside, input)} onUnavailable={() => setMissing(beside.sessionId)} />
          </div>
          <p className="flex items-center gap-3 text-xs text-text-secondary before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">Or</p>
        </>
      ) : null}
      {alone && missing === payment.sessionId ? (
        <>
          <p role="alert" className="text-sm text-destructive-text">PayPal couldn&apos;t load. Refresh the page and try again.</p>
          {children ? <div className="flex gap-2">{children({ paying: false })}</div> : null}
        </>
      ) : (
        <div {...area(payment)}>
          <ProviderForm
            {...options}
            {...eventsFor(payment)}
            payment={payment}
            accent={accent}
            accentStyle={accentStyle}
            onUnavailable={alone ? () => setMissing(payment.sessionId) : onUnavailable}
          >
            {children ? ({ paying: busy }) => children({ paying: busy || Boolean(paying) }) : undefined}
          </ProviderForm>
        </div>
      )}
      <p className="text-center text-xs text-text-tertiary">
        Payments are securely processed by {[payment, beside].filter(Boolean).map(labelOf).join(" and ")}.
      </p>
    </div>
  );
}
