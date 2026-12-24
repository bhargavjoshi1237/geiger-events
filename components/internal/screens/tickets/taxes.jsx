"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CalendarDays, Percent, Plus, Receipt, Trash2, X } from "lucide-react";
import { fromMinorUnits, toMinorUnits } from "@geiger/pay";
import { LogoLoading } from "@geiger/ui";
import { Button } from "@geiger/ui/button";
import { Checkbox } from "@geiger/ui/checkbox";
import { Input } from "@geiger/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";

import { EmptyState, Field, LoadError, SectionCard, SettingRow, SettingsList, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { useProject } from "@/context/project-context";
import { EMPTY_TAX_RATE, computeTax, defaultTaxConfig, taxFor, taxProblem } from "@/lib/events/tax";
import { listEvents } from "@/lib/supabase/events";

import { useProjectCurrency } from "../orders/use_project_currency";
import { currency } from "./constants";
import { SettingsScreen } from "./settings_kit";

const APPLIES_TO = [
  { key: "tickets", label: "Tickets" },
  { key: "addons", label: "Add-ons" },
  { key: "memberships", label: "Memberships" },
];

function TaxSection({ config, set }) {
  return (
    <div className="space-y-6">
      <SectionCard bare>
        <SettingsList>
          <SettingRow
            icon={Receipt}
            title="Charge tax"
            description="Works out tax on every paid order and membership in this project."
            checked={!!config.enabled}
            onCheckedChange={(v) => set({ enabled: v })}
          />
          <SettingRow
            title="My prices already include tax"
            description={
              config.inclusive
                ? "Buyers pay the price you set. The tax inside it is shown on the order and invoice."
                : "Tax is added on top of your prices at checkout."
            }
            checked={!!config.inclusive}
            onCheckedChange={(v) => set({ inclusive: v })}
          />
        </SettingsList>
      </SectionCard>
      <SectionCard bare>
        <Field label="Tax number" hint="Printed on invoices, unless the event's invoice profile has its own.">
          <Input value={config.taxNumber || ""} onChange={(e) => set({ taxNumber: e.target.value })} placeholder="e.g. GB123456789" className="w-full" />
        </Field>
      </SectionCard>
      <Example config={config} />
    </div>
  );
}

// What the rates below do to one ticket, worked out by the code checkout uses.
function Example({ config }) {
  const code = useProjectCurrency();
  const tax = taxFor({ ...config, enabled: true });
  const price = toMinorUnits(100, code);
  const { lines, added } = computeTax(tax, { tickets: price });
  if (!config.enabled || !lines.length) return null;
  const money = (n) => currency(fromMinorUnits(n, code), code);
  return (
    <p className="px-1 text-sm text-text-secondary">
      For a {money(price)} ticket the buyer pays {money(price + added)}, {tax.inclusive ? "which includes" : "with"}{" "}
      {lines.map((line) => `${money(line.amount)} of ${line.name}`).join(" and ")}.
    </p>
  );
}

function RatesSection({ config, set }) {
  const rates = config.rates || [];
  const setRate = (id, patch) => set({ rates: rates.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const add = () => set({ rates: [...rates, { ...EMPTY_TAX_RATE, id: crypto.randomUUID() }] });
  const remove = (id) => {
    const byEvent = Object.fromEntries(Object.entries(config.byEvent || {}).map(([eventId, ids]) => [eventId, ids.filter((x) => x !== id)]));
    set({ rates: rates.filter((r) => r.id !== id), byEvent });
  };
  const addButton = (
    <Button variant="outline" onClick={add}>
      <Plus className="h-4 w-4" /> Add a rate
    </Button>
  );

  if (!rates.length) {
    return (
      <div className="rounded-xl border border-border bg-surface-subtle">
        <EmptyState icon={Percent} title="No tax rates yet" description="Add the rates you have to charge, such as VAT or sales tax. Your accountant or tax office can tell you which apply." action={addButton} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {rates.map((rate) => (
        <SectionCard key={rate.id} bare>
          <div className="flex items-start gap-3">
            <div className="grid min-w-0 flex-1 gap-4 sm:grid-cols-[1fr_9rem]">
              <Field label="Name" hint="Buyers see this at checkout.">
                <Input value={rate.name} onChange={(e) => setRate(rate.id, { name: e.target.value })} placeholder="e.g. VAT" className="w-full" />
              </Field>
              <Field label="Rate">
                <div className="relative">
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step="0.001"
                    inputMode="decimal"
                    value={rate.percent || ""}
                    onChange={(e) => setRate(rate.id, { percent: Number(e.target.value) || 0 })}
                    className="w-full pr-8 tabular-nums"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-text-secondary">%</span>
                </div>
              </Field>
            </div>
            <Button variant="ghost" size="icon" aria-label={`Remove ${rate.name || "this rate"}`} onClick={() => remove(rate.id)}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-3">
            {APPLIES_TO.map(({ key, label }) => (
              <label key={key} className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                <Checkbox checked={!!rate[key]} onCheckedChange={(v) => setRate(rate.id, { [key]: v === true })} />
                {label}
              </label>
            ))}
          </div>
        </SectionCard>
      ))}
      {addButton}
      <p className="text-sm text-text-secondary">
        Tax is worked out after discounts. Donations and late fees aren&apos;t taxed. New rates count from the next order; orders already placed keep theirs.
      </p>
    </div>
  );
}

function EventsSection({ config, set }) {
  const { projectId } = useProject();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);

  useEffect(() => {
    let alive = true;
    listEvents(projectId).then((res) => {
      if (!alive) return;
      setEvents(res ?? []);
      setLoadFailed(Boolean(projectId) && !res);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const byEvent = config.byEvent || {};
  const rates = config.rates || [];
  const names = useMemo(() => new Map(events.map((e) => [e.id, e.name])), [events]);
  const rest = events.filter((e) => !byEvent[e.id]);
  const setEvent = (id, ids) => set({ byEvent: { ...byEvent, [id]: ids } });
  const clear = (id) => set({ byEvent: Object.fromEntries(Object.entries(byEvent).filter(([key]) => key !== id)) });

  if (loadFailed) return <LoadError what="your events" onRetry={retryLoad} />;
  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <LogoLoading size={40} label="Loading events" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {Object.entries(byEvent).map(([id, ids]) => (
        <SectionCard key={id} bare>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{names.get(id) || "An event that was removed"}</p>
              <p className="text-xs text-text-secondary">{ids.length ? "Only the rates ticked here" : "No tax at this event"}</p>
            </div>
            <Button variant="ghost" size="icon" aria-label="Use every rate for this event again" onClick={() => clear(id)}>
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-3">
            {rates.map((rate) => (
              <label key={rate.id} className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                <Checkbox checked={ids.includes(rate.id)} onCheckedChange={(v) => setEvent(id, v === true ? [...ids, rate.id] : ids.filter((x) => x !== rate.id))} />
                {rate.name || "Unnamed rate"} {rate.percent}%
              </label>
            ))}
          </div>
        </SectionCard>
      ))}
      {rest.length ? (
        <Select value="" onValueChange={(id) => setEvent(id, [])}>
          <SelectTrigger className="w-full sm:w-72">
            <SelectValue placeholder="Set an event's own rates" />
          </SelectTrigger>
          <SelectContent className="max-h-64">
            {rest.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.name || "Untitled event"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <p className="text-sm text-text-secondary">Every other event charges all of your rates.</p>
    </div>
  );
}

const SECTIONS = [
  { key: "tax", label: "Tax", icon: Receipt, desc: "Whether you charge tax, and whether your prices already include it.", render: TaxSection },
  { key: "rates", label: "Rates", icon: Percent, desc: "The taxes you charge and what each one applies to.", render: RatesSection },
  { key: "events", label: "Events", icon: CalendarDays, desc: "Events that charge different taxes, or none.", render: EventsSection },
];

export function TaxesScreen() {
  return (
    <SettingsScreen
      module="tax"
      title="Taxes"
      description="Taxes added at checkout and shown on orders, receipts, invoices and refunds. You enter the rates; Geiger doesn't work out which ones you owe or file them."
      defaultConfig={defaultTaxConfig}
      validate={taxProblem}
      sections={SECTIONS}
    />
  );
}

export default TaxesScreen;
