"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { CircleDollarSign, Coins } from "lucide-react";
import { convertMinor } from "@/lib/events/currencies";
import { fromMinorUnits, toMinorUnits } from "@geiger/pay";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";

import { Field, SectionCard, SettingRow } from "@/components/internal/shared/screen_kit";
import { useProject } from "@/context/project-context";
import { getSetting, upsertSetting } from "@/lib/supabase/ticketing_settings";

import { useProjectCurrency } from "../orders/use_project_currency";
import { CURRENCY_PRESETS, currency, defaultCurrencyConfig } from "./constants";
import { RecordsScreen } from "./records_kit";

const KINDS = [{ value: "currency", label: "Currency", defaultConfig: defaultCurrencyConfig }];

function CurrencySelect({ value, onChange, disabled, label }) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-64">
        {CURRENCY_PRESETS.map((p) => (
          <SelectItem key={p.code} value={p.code}>
            {p.code} · {p.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// The currency prices are set in, for every event that hasn't chosen its own.
function BaseCurrency() {
  const { projectId } = useProject();
  const [config, setConfig] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    getSetting(projectId, "currency").then((res) => alive && setConfig(res?.config || null));
    return () => {
      alive = false;
    };
  }, [projectId]);

  const save = async (code) => {
    setSaving(true);
    const res = await upsertSetting(projectId, "currency", { ...config, base: code.toLowerCase() });
    setSaving(false);
    if (!res) {
      toast.error("Couldn't save the currency. Try again.");
      return;
    }
    setConfig(res.config);
    toast.success(`Prices are now in ${code}.`);
  };

  return (
    <SectionCard bare>
      <SettingRow
        icon={CircleDollarSign}
        title="Your prices are in"
        description="Used by events that haven't chosen their own currency, and by memberships. Changing it doesn't convert prices you've already set."
        control={
          <div className="w-44">
            <CurrencySelect label="Your prices are in" value={String(config?.base || "usd").toUpperCase()} onChange={save} disabled={!config || saving} />
          </div>
        }
      />
    </SectionCard>
  );
}

function CurrencySection({ config, setConfig }) {
  const base = useProjectCurrency();
  const set = (patch) => setConfig({ ...config, ...patch });
  const code = String(config.code || "USD").toLowerCase();
  const rate = Number(config.rate) || 0;
  const same = code === base;

  return (
    <SectionCard bare>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Currency">
          <CurrencySelect label="Currency" value={config.code || "USD"} onChange={(value) => set({ code: value })} />
        </Field>
        <Field label="Rate" hint={`How much ${code.toUpperCase()} one ${base.toUpperCase()} is worth. You set it; it doesn't follow the market.`}>
          <Input
            type="number"
            min={0}
            step="0.0001"
            inputMode="decimal"
            value={config.rate ?? 1}
            onChange={(e) => set({ rate: Number(e.target.value) || 0 })}
            className="w-full tabular-nums"
          />
        </Field>
      </div>
      <p className="mt-4 text-sm text-text-secondary">
        {same
          ? "This is already the currency your prices are in, so buyers won't see it as a choice."
          : rate > 0
            ? `A ${currency(20, base)} ticket costs ${currency(fromMinorUnits(convertMinor(toMinorUnits(20, base), base, { code, rate }), code), code)}.`
            : "Set a rate above zero to offer this currency."}
      </p>
      <p className="mt-2 text-sm text-text-secondary">
        The order keeps your own currency. The buyer is charged in the one they pick, and your payment provider settles it to your account. Square only takes your own currency, so a Square account on its own can&apos;t offer others.
      </p>
    </SectionCard>
  );
}

const SECTIONS = [
  { key: "currency", label: "Currency", icon: CircleDollarSign, desc: "A currency buyers can choose to pay in at checkout.", render: CurrencySection },
];

export function MultiCurrencyScreen() {
  const base = useProjectCurrency();
  return (
    <RecordsScreen
      module="currency"
      title="Multi-currency"
      description="Other currencies buyers can pay in, at rates you set. Every active one is offered at every event, unless an event attaches its own choice."
      singular="currency"
      icon={Coins}
      kinds={KINDS}
      summarize={(r) => `${r.config?.code || "USD"} · 1 ${base.toUpperCase()} = ${Number(r.config?.rate) || 0} ${r.config?.code || "USD"}`}
      sections={SECTIONS}
      intro={<BaseCurrency />}
    />
  );
}

export default MultiCurrencyScreen;
