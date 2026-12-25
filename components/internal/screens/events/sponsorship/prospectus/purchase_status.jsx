"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Clock, Loader2, Undo2 } from "lucide-react";

import { sponsorshipStatus } from "@/lib/events/sponsor_purchase";

const TRIES = 30;

// What each answer means to the buyer. "Booked" only once the database has given them the spot.
const VIEW = {
  held: { icon: Loader2, spin: true, title: () => "Confirming your payment", text: () => "This usually takes a few seconds." },
  slow: { icon: Clock, title: () => "Your payment is still being confirmed", text: () => "We'll email you as soon as it's done, so you can close this page." },
  paid: { icon: CheckCircle2, title: (name) => `You're sponsoring ${name}`, text: (spot) => `${spot} is booked. You'll get an email with a link to your own page, where you add your logo and details.` },
  returned: { icon: Undo2, title: () => "Nothing was booked", text: (spot) => `${spot} was no longer available when your payment arrived. Your money is on its way back in full.` },
  refunded: { icon: Undo2, title: () => "This sponsorship was refunded", text: (spot) => `${spot} is no longer yours, and your money is on its way back.` },
};

function Notice({ view, name, spot }) {
  const { icon: Icon, spin, title, text } = view;
  return (
    <div role="status" className="flex items-start gap-3 rounded-2xl border border-border bg-surface-subtle px-6 py-5">
      <Icon className={spin ? "mt-0.5 h-5 w-5 shrink-0 animate-spin text-text-secondary" : "mt-0.5 h-5 w-5 shrink-0 text-foreground"} />
      <div className="min-w-0 space-y-1">
        <h2 className="text-base font-semibold text-foreground">{title(name)}</h2>
        <p className="text-sm text-text-secondary">{text(spot)}</p>
      </div>
    </div>
  );
}

// Asks how the purchase went until Stripe's message has arrived, for about two minutes.
export function SponsorPurchaseStatus({ event, orderId }) {
  const [state, setState] = useState({ status: "held", spotName: "" });

  useEffect(() => {
    let alive = true;
    let timer = null;
    let tries = 0;
    const check = async () => {
      const res = await sponsorshipStatus(event.id, orderId);
      if (!alive) return;
      if (!res.error && res.status !== "held") {
        setState(res);
        return;
      }
      tries += 1;
      if (tries >= TRIES) setState({ status: "slow", spotName: "" });
      else timer = setTimeout(check, tries < 10 ? 2000 : 5000);
    };
    check();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [event.id, orderId]);

  return <Notice view={VIEW[state.status] || VIEW.slow} name={event.name || "this event"} spot={state.spotName || "The package"} />;
}

export function SponsorPaymentCancelled() {
  return (
    <p role="status" className="rounded-2xl border border-border bg-surface-subtle px-6 py-4 text-sm text-text-secondary">
      You left before paying, so you haven&apos;t been charged and nothing is booked.
    </p>
  );
}

export default SponsorPurchaseStatus;
