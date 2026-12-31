"use client";

import React from "react";
import { ACCOUNT_STATUS } from "@geiger/pay";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { ScreenHeader } from "@/components/internal/shared/screen_kit";
import { CheckoutRouting } from "@/components/internal/screens/settings/payment_settings/checkout_routing";
import { PaymentsGate } from "@/components/internal/screens/settings/payment_settings/payments_gate";
import { StripeAccountCard } from "@/components/internal/screens/settings/payment_settings/stripe_account_card";
import { usePaymentSettings } from "@/components/internal/screens/settings/payment_settings/use_payment_settings";
import { CardRulesCard } from "./payments/card_rules_card";
import { MethodsCard } from "./payments/methods_card";

export function PaymentMethodsScreen() {
  const view = usePaymentSettings();
  const { projectId } = view;

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Payments & Methods"
        description="How buyers pay for tickets, through your organization's Stripe account. Only organization owners can change these."
      />

      <PaymentsGate view={view}>
        {({ account, demoMode, canManage }) => (
          <>
            <CheckoutRouting demoMode={demoMode} account={account} canManage={canManage} />
            <StripeAccountCard account={account} canManage={canManage} stripe={view.stripe} />
            {account.status === ACCOUNT_STATUS.ACTIVE ? (
              <MethodsCard key={`methods-${projectId}`} projectId={projectId} canManage={canManage} />
            ) : null}
            <CardRulesCard key={`rules-${projectId}`} projectId={projectId} />
          </>
        )}
      </PaymentsGate>
    </MainScreenWrapper>
  );
}

export default PaymentMethodsScreen;
