"use client";

import React from "react";
import { CalendarClock, ListChecks, SlidersHorizontal } from "lucide-react";

import {
  Field,
  SectionCard,
  SettingsList,
  SettingRow,
} from "@/components/internal/shared/screen_kit";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";

import { useProjectCurrency } from "../orders/use_project_currency";
import { PlanList } from "./plan_list";
import { SettingsScreen } from "./settings_kit";
import { NumField as Num } from "./controls";
import { defaultPaymentPlanConfig, CADENCE_OPTIONS } from "./constants";

// --- Edit sections -----------------------------------------------------------
// settings_kit renders each as an element, never calls it.

function PaymentPlansSection({ config, set }) {
  return (
    <SectionCard bare>
      <SettingsList>
        <SettingRow
          icon={CalendarClock}
          title="Enable payment plans"
          description="Buyers can choose to pay a deposit now and the rest later, by card."
          checked={!!config.enabled}
          onCheckedChange={(v) => set({ enabled: v })}
        />
      </SettingsList>
    </SectionCard>
  );
}

function PlanTermsSection({ config, set }) {
  const code = useProjectCurrency();
  return (
    <SectionCard bare>
      <div className="grid gap-4 sm:grid-cols-2">
        <Num
          label="Installments"
          hint="Payments after the deposit, up to 12. The last one is always at least 2 days before the event, so buyers who order late get fewer."
          value={config.installments ?? 3}
          onChange={(v) => set({ installments: v })}
          min={1}
          unit="payments"
        />
        <Num
          label="Deposit"
          hint="Taken at checkout, between 1% and 90%."
          value={config.depositPercent ?? 20}
          onChange={(v) => set({ depositPercent: v })}
          unit="%"
        />
        <Field label="Cadence">
          <Select
            value={config.cadence || "monthly"}
            onValueChange={(v) => set({ cadence: v })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CADENCE_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Num
          label="Late fee"
          hint="Added once when a card is refused. 0 = none."
          value={config.lateFee ?? 0}
          onChange={(v) => set({ lateFee: v })}
          unit={code.toUpperCase()}
        />
      </div>
      <p className="mt-4 text-sm text-text-secondary">
        Buyers get their tickets when they pay the deposit. If a card is refused we email them a link to pay and try it 3 more times over 10 days. After that the order shows &quot;Card refused&quot;, and cancelling it is up to you. Group orders and orders in another currency are always paid in full.
      </p>
    </SectionCard>
  );
}

const SECTIONS = [
  {
    key: "plans",
    label: "Payment plans",
    icon: CalendarClock,
    desc: "Let buyers spread an order over several payments.",
    render: PaymentPlansSection,
  },
  {
    key: "terms",
    label: "Plan terms",
    icon: SlidersHorizontal,
    desc: "Defaults for how installments are split.",
    render: PlanTermsSection,
  },
  {
    key: "running",
    label: "Running plans",
    icon: ListChecks,
    desc: "Orders being paid in parts.",
    render: PlanList,
  },
];

export function PaymentPlansScreen() {
  return (
    <SettingsScreen
      module="payment_plan"
      title="Payment Plans"
      description="Let buyers pay for tickets in parts. This counts for every event with a date that hasn't chosen for itself."
      defaultConfig={defaultPaymentPlanConfig}
      sections={SECTIONS}
    />
  );
}

export default PaymentPlansScreen;
