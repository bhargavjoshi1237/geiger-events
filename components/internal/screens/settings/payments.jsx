"use client";

import React, { useState } from "react";
import { FlaskConical, Loader2 } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { ScreenHeader, SectionCard, SettingRow } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Switch } from "@geiger/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import { CheckoutRouting } from "./payment_settings/checkout_routing";
import { PaymentAccounts } from "./payment_settings/payment_accounts";
import { PaymentsGate } from "./payment_settings/payments_gate";
import { usePaymentSettings } from "./payment_settings/use_payment_settings";

function DemoModeCard({ settings, onChange }) {
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const { demoMode, demoAvailable, canManage } = settings;

  async function save(next) {
    setSaving(true);
    const ok = await onChange(next);
    setSaving(false);
    if (ok) setConfirming(false);
  }

  let description = "Run this project's ticket checkout in Geiger's Stripe sandbox while you set up or rehearse. No real money moves.";
  if (!demoAvailable) description = "Geiger's demo sandbox isn't configured for this site.";
  else if (!canManage) description += " Only organization owners can change this.";

  return (
    <SectionCard title="Demo mode" description="Try ticket checkout end to end with Stripe test cards.">
      <SettingRow
        icon={FlaskConical}
        title="Process payments in Geiger's demo sandbox"
        description={description}
        control={
          <div className="flex items-center gap-2">
            {saving ? <Loader2 className="size-4 animate-spin text-text-secondary" /> : null}
            <Switch
              checked={demoMode}
              disabled={saving || !canManage || (!demoAvailable && !demoMode)}
              aria-label="Demo mode"
              onCheckedChange={(next) => (next ? setConfirming(true) : save(false))}
            />
          </div>
        }
      />

      <Dialog open={confirming} onOpenChange={(open) => !saving && setConfirming(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Turn on demo mode?</DialogTitle>
            <DialogDescription>
              Every ticket checkout in this project will use Geiger&apos;s Stripe sandbox instead of your own
              accounts. Anyone can get tickets with a test card and no money is collected, so only use it before tickets
              go on sale.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={saving}>
              Cancel
            </Button>
            <Button className="bg-primary text-primary-foreground" onClick={() => save(true)} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Turn On Demo Mode
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SectionCard>
  );
}

export function PaymentsSettingsScreen() {
  const view = usePaymentSettings();

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Payments"
        description="Choose where ticket sales are paid: your organization's own accounts, or Geiger's demo sandbox while you try things out."
      />

      <PaymentsGate view={view}>
        {(settings) => (
          <>
            <CheckoutRouting settings={settings} />
            <PaymentAccounts view={view} />
            <DemoModeCard
              settings={settings}
              onChange={(demoMode) => view.changeOptions({ demoMode }, demoMode ? "Demo mode is on" : "Demo mode is off")}
            />
          </>
        )}
      </PaymentsGate>

      <p className="text-xs text-text-secondary">
        Connected accounts belong to your organization, so every Geiger app uses the same ones. Demo mode, PayPal and who
        takes your cards are set per project. Only organization owners whose role here
        allows Manage billing can change any of it. Payment methods and card rules are under Tickets, Payments & Methods.
      </p>
    </MainScreenWrapper>
  );
}

export default PaymentsSettingsScreen;
