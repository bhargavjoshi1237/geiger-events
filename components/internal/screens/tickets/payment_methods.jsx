"use client";

import React from "react";
import { CreditCard, ExternalLink } from "lucide-react";
import { Badge } from "@geiger/ui/badge";
import { Button } from "@geiger/ui/button";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { EmptyState, ScreenHeader, SectionCard } from "@/components/internal/shared/screen_kit";

import { StripeOverview } from "./stripe_overview";

const STRIPE_METHODS = "https://dashboard.stripe.com/settings/payment_methods";

function MethodList({ title, description, methods, badge, variant }) {
  if (!methods.length) return null;
  return (
    <SectionCard title={title} description={description}>
      <ul className="grid gap-x-8 sm:grid-cols-2">
        {methods.map((m) => (
          <li key={m.key} className="flex items-center justify-between gap-3 border-b border-border py-3 text-sm text-foreground">
            {m.name}
            <Badge variant={variant}>{badge}</Badge>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

export function PaymentMethodsScreen() {
  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Payments & Methods"
        description="The ways buyers can pay at checkout. Your Stripe account decides these, so you switch them on and off there."
        actions={
          <Button asChild variant="outline">
            <a href={STRIPE_METHODS} target="_blank" rel="noopener noreferrer">
              Change in Stripe <ExternalLink className="h-4 w-4" />
            </a>
          </Button>
        }
      />
      <StripeOverview view="methods" notConnected="Connect one to take cards and other payment methods at checkout.">
        {({ methods }) =>
          methods.length ? (
            <>
              <MethodList
                title="Offered at checkout"
                description="Stripe shows each buyer the ones that work for their country, currency and order. Payment plans only take cards."
                methods={methods.filter((m) => m.on)}
                badge="On"
                variant="success"
              />
              <MethodList title="Not offered" description="Switched off, or not available to your account yet." methods={methods.filter((m) => !m.on)} badge="Off" variant="neutral" />
            </>
          ) : (
            <div className="rounded-xl border border-border bg-surface-subtle">
              <EmptyState icon={CreditCard} title="Stripe didn't list any methods" description="Open your Stripe dashboard to see what buyers can pay with." />
            </div>
          )
        }
      </StripeOverview>
    </MainScreenWrapper>
  );
}

export default PaymentMethodsScreen;
