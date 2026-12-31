"use client";

import { useState } from "react";
import { Loader2, Store, Wallet } from "lucide-react";
import { toast } from "sonner";
import { ACCOUNT_STATUS } from "@geiger/pay";
import { Badge } from "@geiger/ui/badge";
import { Button } from "@geiger/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";

import { SettingRow } from "@/components/internal/shared/screen_kit";
import { changePaymentMethods } from "@/lib/pay/client";
import { AccountCard } from "./account_card";
import { PaymentMethodsEditor } from "./payment_methods_editor";
import { countryName } from "./status";
import { StripeAccountCard } from "./stripe_account_card";

const isActive = (account) => account?.status === ACCOUNT_STATUS.ACTIVE;
const Row = ({ children }) => <div className="px-4 py-3">{children}</div>;

// Moves a project's cards to an account that is ready but not in use.
function UseForCards({ label, current, onUse }) {
  const [saving, setSaving] = useState(false);
  async function use() {
    setSaving(true);
    await onUse();
    setSaving(false);
  }
  return (
    <Row>
      <SettingRow
        title={`Take cards with ${label}`}
        description={`This project's cards go through ${current} now. Orders already paid there can still be refunded.`}
        control={
          <Button size="sm" variant="outline" disabled={saving} onClick={use}>
            {saving ? <Loader2 className="animate-spin" /> : null}
            Use {label}
          </Button>
        }
      />
    </Row>
  );
}

// Which of the organizer's Square locations sells, which also decides the currency.
function LocationPicker({ projectId, account, canManage, onChanged }) {
  const [saving, setSaving] = useState(false);
  async function pick(locationId) {
    setSaving(true);
    const result = await changePaymentMethods(projectId, "square", { locationId });
    setSaving(false);
    if (result.error) {
      toast.error(result.error.message || "Couldn't change the location.");
      return;
    }
    toast.success("Location changed");
    onChanged();
  }
  return (
    <Row>
      <SettingRow
        title="Location"
        description="Sales count towards this Square location. Only events priced in its currency can be sold."
        control={
          <Select value={account.locationId || ""} onValueChange={pick} disabled={!canManage || saving}>
            <SelectTrigger size="sm" className="w-64" aria-label="Square location">
              <SelectValue placeholder="Choose a location" />
            </SelectTrigger>
            <SelectContent>
              {account.locations.map((item) => (
                <SelectItem key={item.id} value={item.id} disabled={!item.ready}>
                  {[item.name, item.currency?.toUpperCase(), item.ready ? "" : "No card payments"].filter(Boolean).join(" · ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
    </Row>
  );
}

function PaypalSwitch({ settings, onChange }) {
  const [saving, setSaving] = useState(false);
  async function change(on) {
    setSaving(true);
    await onChange({ paypal: on }, on ? "PayPal is on for this project" : "PayPal is off for this project");
    setSaving(false);
  }
  return (
    <Row>
      <SettingRow
        title="Offer PayPal on this project"
        description="Shown beside your card form, or on its own while you don't take cards."
        checked={settings.paypal}
        disabled={!settings.canManage || saving}
        onCheckedChange={change}
      />
    </Row>
  );
}

// Every account the organization can be paid into. Square and PayPal only show once Geiger can connect them.
export function PaymentAccounts({ view }) {
  const { settings, projectId, actions, changeOptions } = view;
  const { account, gateways, cardProvider, canManage } = settings;
  const { square, paypal } = gateways;
  const inUse = <Badge variant="info">Takes this project&apos;s cards</Badge>;
  const switchTo = (provider, label, current) =>
    canManage && cardProvider !== provider ? (
      <UseForCards label={label} current={current} onUse={() => changeOptions({ cardProvider: provider }, `${label} now takes this project's cards`)} />
    ) : null;
  const place = (item) => (item?.country ? <span>{countryName(item.country)}</span> : null);

  return (
    <>
      <StripeAccountCard
        account={account}
        canManage={canManage}
        actions={actions.stripe}
        badge={square.configured && cardProvider === "stripe" ? inUse : null}
      >
        {isActive(account) ? switchTo("stripe", "Stripe", "Square") : null}
      </StripeAccountCard>

      {square.configured ? (
        <AccountCard
          label="Square"
          icon={Store}
          description="Cards, Apple Pay, Google Pay and Cash App Pay, paid out to your organization's Square account."
          account={square.account}
          canManage={canManage}
          actions={actions.square}
          badge={cardProvider === "square" ? inUse : null}
          meta={place(square.account)}
          intro="Sign in to Square to connect the account you already use."
          notice={square.account?.notice}
          disconnectNote="Cards held for your waitlists are let go. Connect it again to refund orders that were paid through it."
        >
          {square.account?.locations?.length ? (
            <LocationPicker projectId={projectId} account={square.account} canManage={canManage} onChanged={actions.square.refresh} />
          ) : null}
          {isActive(square.account) ? switchTo("square", "Square", "Stripe") : null}
        </AccountCard>
      ) : null}

      {paypal.configured ? (
        <AccountCard
          label="PayPal"
          icon={Wallet}
          description="PayPal, and Venmo for accounts in the United States. The money goes to your PayPal balance."
          account={paypal.account}
          canManage={canManage}
          actions={actions.paypal}
          meta={place(paypal.account)}
          intro="Sign in to PayPal to connect a business account."
          notice={paypal.account?.notice}
          disconnectNote="Payments held for your waitlists are let go. To remove Geiger's access completely, also remove it from your PayPal account settings."
        >
          <PaypalSwitch settings={settings} onChange={changeOptions} />
          {settings.paypal && paypal.account?.country === "US" ? (
            <div className="px-4 py-4">
              <PaymentMethodsEditor projectId={projectId} provider="paypal" canManage={canManage} />
            </div>
          ) : null}
        </AccountCard>
      ) : null}
    </>
  );
}
