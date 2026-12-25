"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { ShieldCheck } from "lucide-react";

import { SecondaryScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  Field,
  ScreenHeader,
  SectionCard,
} from "@/components/internal/shared/screen_kit";
import { Input } from "@geiger/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { LoadingArea } from "@/components/internal/workspace/workspace_states";
import { useAddons } from "@/context/addons-context";
import { getAddon } from "@/addons";
import {
  COMMISSION_BASE_OPTIONS,
  DISCOUNT_HANDLING_OPTIONS,
} from "../lib/constants";

// Project-level defaults for the Affiliates addon. These seed a NEW program;
// they never reach an existing one, because each event's program is independent
// once created. Stored in events.project_addons.config for addon "affiliates".

const ADDON_ID = "affiliates";

export function AffiliateSettingsScreen() {
  const { getConfig, setConfig, loading } = useAddons();
  const manifest = getAddon(ADDON_ID);
  const stored = getConfig(ADDON_ID);
  const config = { ...(manifest?.defaultConfig || {}), ...stored };
  const [saving, setSaving] = useState(false);

  const save = async (patch) => {
    setSaving(true);
    const ok = await setConfig(ADDON_ID, { ...config, ...patch });
    setSaving(false);
    if (ok) toast.success("Defaults saved");
    else toast.error("Couldn't save those defaults.");
  };

  if (loading) {
    return (
      <SecondaryScreenWrapper>
        <ScreenHeader title="Affiliate settings" />
        <LoadingArea />
      </SecondaryScreenWrapper>
    );
  }

  return (
    <SecondaryScreenWrapper>
      <ScreenHeader
        title="Affiliate settings"
        description="What a new program starts with. Programs you already have keep their own settings."
      />

      <div className="space-y-6">
        <SectionCard
          title="Attribution defaults"
          description="You can change these on each program."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Remember a visit for (days)"
              hint="The latest affiliate link a buyer opened gets the sale. Safari forgets it after 7 days whatever you set."
            >
              <Input
                type="number"
                min={1}
                max={365}
                defaultValue={config.attributionWindowDays}
                disabled={saving}
                onBlur={(e) =>
                  save({ attributionWindowDays: Number(e.target.value) || 30 })
                }
              />
            </Field>
            <Field label="Commission base">
              <Select
                value={config.commissionBase}
                disabled={saving}
                onValueChange={(v) => save({ commissionBase: v })}
              >
                <SelectTrigger className="border-border bg-surface-card">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-border bg-surface-subtle">
                  {COMMISSION_BASE_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field
              label="Discount handling"
              hint="After the discount means you never pay commission on money you gave away."
            >
              <Select
                value={config.discountHandling}
                disabled={saving}
                onValueChange={(v) => save({ discountHandling: v })}
              >
                <SelectTrigger className="border-border bg-surface-card">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-border bg-surface-subtle">
                  {DISCOUNT_HANDLING_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
        </SectionCard>

        <SectionCard title="Rules that always apply">
          <ul className="space-y-2 text-sm leading-relaxed text-text-secondary">
            <li className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /> An affiliate never earns on an order they place with their own email address, including a group they book for others.</li>
            <li className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /> The server records the commission when an order is booked, once per order.</li>
          </ul>
        </SectionCard>

        <SectionCard title="From sale to payout">
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-text-secondary">
            <li>A booked order adds a commission that waits for your approval.</li>
            <li>Approve it under Commissions when you&apos;re happy the order will stand.</li>
            <li>Under Affiliate Payouts, collect what&apos;s approved, send the money yourself, and mark it as sent. Geiger doesn&apos;t send money to affiliates.</li>
          </ol>
          <p className="mt-3 text-sm leading-relaxed text-text-secondary">A refund takes back the same share of the commission. If you had already paid it, it comes off the affiliate&apos;s next payout in that currency.</p>
        </SectionCard>
      </div>
    </SecondaryScreenWrapper>
  );
}

export default AffiliateSettingsScreen;
