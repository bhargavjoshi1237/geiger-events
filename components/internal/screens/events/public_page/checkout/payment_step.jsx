"use client";

import { ArrowLeft } from "lucide-react";

import { Button } from "@geiger/ui/button";

import { OrderSummary } from "./order_totals";
import { PayForm } from "./pay_form";

// The last step: what they're buying on the left, the payment form on the right.
export function PaymentStep({ event, checkout, accent, accentStyle }) {
  const { payment, startPayment, finishPayment, failPayment, payOnStripe, leavePayment } = checkout;
  return (
    <div className="grid gap-6 md:grid-cols-2 md:items-start">
      <OrderSummary event={event} checkout={checkout} />

      <div className="md:border-l md:border-border md:pl-6">
        <PayForm
          payment={payment}
          askName={payment?.askName}
          nameOptional={payment?.nameOptional}
          accent={accent}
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
        </PayForm>
      </div>
    </div>
  );
}
