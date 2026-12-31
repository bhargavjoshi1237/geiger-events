"use client";

import dynamic from "next/dynamic";

import { InPagePaymentLoading } from "./payment_loading";

// Payment code is only fetched once a buyer gets this far.
const InPagePayment = dynamic(() => import("@geiger/pay/react/checkout").then((mod) => mod.InPagePayment), {
  ssr: false,
  loading: () => <InPagePaymentLoading />,
});

// The payment form for whoever takes the money. `payment` is what the checkout API answered; null while it's being opened.
export function PayForm({ payment, accent, accentStyle, ...form }) {
  return (
    <div className="grid content-start gap-4">
      {payment ? <InPagePayment payment={payment} accent={accent.color} accentStyle={accentStyle} {...form} /> : <InPagePaymentLoading />}
      <p className="text-center text-xs text-text-tertiary">Payments are securely processed by Stripe.</p>
    </div>
  );
}
