"use client";

import React from "react";
import { ACCOUNT_STATUS } from "@geiger/pay";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { ScreenHeader } from "@/components/internal/shared/screen_kit";
import { CheckoutRouting } from "@/components/internal/screens/settings/payment_settings/checkout_routing";
import { PaymentAccounts } from "@/components/internal/screens/settings/payment_settings/payment_accounts";
import { PaymentsGate } from "@/components/internal/screens/settings/payment_settings/payments_gate";
import { cardAccount } from "@/components/internal/screens/settings/payment_settings/routing_view";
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
        description="Where ticket money goes and how buyers can pay. Only organization owners can change these."
      />

      <PaymentsGate view={view}>
        {(settings) => (
          <>
            <CheckoutRouting settings={settings} />
            <PaymentAccounts view={view} />
            {cardAccount(settings).account?.status === ACCOUNT_STATUS.ACTIVE ? (
              <MethodsCard
                key={`methods-${projectId}-${settings.cardProvider}`}
                projectId={projectId}
                provider={settings.cardProvider}
                canManage={settings.canManage}
              />
            ) : null}
            <CardRulesCard key={`rules-${projectId}`} projectId={projectId} provider={settings.cardProvider} />
          </>
        )}
      </PaymentsGate>
    </MainScreenWrapper>
  );
}

export default PaymentMethodsScreen;
