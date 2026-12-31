"use client";

import { ArrowLeft } from "lucide-react";

import { Button } from "@geiger/ui/button";

import { OrderSummary } from "./order_totals";
import { PayForm } from "./pay_form";

// The last step: what they're buying on the left, the payment form on the right.
export function PaymentStep({ event, checkout, accent, accentStyle }) {
  const { payment, leaveForPayment, startPayment, finishPayment, failPayment, payOnStripe, leavePayment } = checkout;
  // Back from approving it elsewhere: the order was made before this page was opened, so only its payment is known here.
  const alone = Boolean(payment?.resumed);
  return (
    <div className={alone ? "mx-auto w-full max-w-md" : "grid gap-6 md:grid-cols-2 md:items-start"}>
      {alone ? null : <OrderSummary event={event} checkout={checkout} />}

      <div className={alone ? undefined : "md:border-l md:border-border md:pl-6"}>
        <PayForm
          payment={payment}
          paypal={payment?.paypal}
          askName={payment?.askName}
          nameOptional={payment?.nameOptional}
          accent={accent}
          accentStyle={accentStyle}
          onLeave={leaveForPayment}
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
        </PayForm>
      </div>
    </div>
  );
}
