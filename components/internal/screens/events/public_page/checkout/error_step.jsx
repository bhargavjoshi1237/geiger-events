"use client";

import { useTransition } from "react";
import { AlertCircle, Loader2 } from "lucide-react";

import { Button } from "@geiger/ui/button";

export function ErrorStep({ checkout, accentStyle, onClose }) {
  const { errorMsg, setStep, retryStep, paymentIssue, recheckPayment } = checkout;
  const [checking, startCheck] = useTransition();
  // Paid but sold out needs the organiser, so there is nothing left for the buyer to press.
  const retry = paymentIssue
    ? paymentIssue.retry && recheckPayment
      ? { label: "Check Again", run: () => startCheck(recheckPayment) }
      : null
    : { label: "Try Again", run: () => setStep(retryStep) };

  return (
    <div role="alert" className="flex flex-col items-center gap-4 py-2 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500/10 text-red-400">
        <AlertCircle className="h-8 w-8" />
      </div>
      <p className="text-sm text-muted-foreground">{errorMsg}</p>
      <div className="flex w-full gap-2">
        <Button
          variant="outline"
          className="flex-1 border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
          onClick={onClose}
        >
          Close
        </Button>
        {retry ? (
          <Button style={accentStyle} className="flex-1 hover:opacity-90" onClick={retry.run} disabled={checking}>
            {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {retry.label}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
