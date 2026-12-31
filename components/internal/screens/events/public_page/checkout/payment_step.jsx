"use client";

import dynamic from "next/dynamic";
import { ArrowLeft } from "lucide-react";

import { Button } from "@geiger/ui/button";

import { OrderSummary } from "./order_totals";
import { InPagePaymentLoading } from "./payment_loading";

// Stripe's code is only fetched once a buyer gets this far.
const InPagePayment = dynamic(() => import("@geiger/pay/react/checkout").then((mod) => mod.InPagePayment), {
  ssr: false,
  loading: () => <InPagePaymentLoading />,
});

// The last step: what they're buying on the left, Stripe's payment form on the right.
export function PaymentStep({ event, checkout, accent, accentStyle }) {
  const { payment, startPayment, finishPayment, failPayment, payOnStripe, leavePayment } = checkout;
  return (
    <div className="grid gap-6 md:grid-cols-2 md:items-start">
      <OrderSummary event={event} checkout={checkout} />

      <div className="grid content-start gap-4 md:border-l md:border-border md:pl-6">
        {payment ? (
          <InPagePayment
            payment={payment}
            askName={payment.askName}
            nameOptional={payment.nameOptional}
            accent={accent.color}
            accentStyle={accentStyle}
            onStart={startPayment}
            onPaid={finishPayment}
            onFailed={failPayment}
            onUnavailable={payOnStripe}
          >
            {({ paying }) => (
              <Button
                type="button"
                variant="outline"
                className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                disabled={paying}
                onClick={leavePayment}
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </Button>
            )}
          </InPagePayment>
        ) : (
          <InPagePaymentLoading />
        )}
        <p className="text-center text-xs text-text-tertiary">
          Payments are securely processed by Stripe.
        </p>
      </div>
    </div>
  );
}
