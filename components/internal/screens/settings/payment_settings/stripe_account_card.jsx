"use client";

import { useState } from "react";
import { CONNECT_COUNTRIES } from "@geiger/pay";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";

import { AccountCard } from "./account_card";
import { accountRows, countryName, needsSetup } from "./status";

// Only rendered after the client-side settings fetch, so reading navigator can't cause a hydration mismatch.
function detectCountry() {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    if (CONNECT_COUNTRIES.some((item) => item.code === region)) return region;
  } catch {}
  return "US";
}

export function StripeAccountCard({ account, canManage, actions, badge, notice, children }) {
  const [country, setCountry] = useState(detectCountry);
  return (
    <AccountCard
      label="Stripe"
      description="Cards, Apple Pay, Google Pay and more, paid out to your organization's Stripe account."
      account={account}
      canManage={canManage}
      actions={{ ...actions, connect: () => actions.connect(account?.country || country) }}
      badge={badge}
      notice={notice}
      meta={
        <>
          {account?.country ? <span>{countryName(account.country)}</span> : null}
          <span className="truncate font-mono">{account?.stripeAccountId}</span>
        </>
      }
      intro={canManage ? "Choose where your business is based. This can't be changed later." : "Not connected yet."}
      continues={needsSetup(account)}
      picker={
        <Select value={country} onValueChange={setCountry}>
          <SelectTrigger size="sm" className="w-44" aria-label="Business country">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CONNECT_COUNTRIES.map((item) => (
              <SelectItem key={item.code} value={item.code}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
      rows={account?.status ? accountRows(account) : []}
      disconnectNote="To remove Geiger's access completely, also revoke it from your Stripe Dashboard."
    >
      {children}
    </AccountCard>
  );
}
