"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlignLeft,
  CircleDollarSign,
  Layers,
  Package,
  Plus,
  Sigma,
  Trash2,
} from "lucide-react";

import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { useProject } from "@/context/project-context";
import { listRecords } from "@/lib/supabase/ticketing";

import { useProjectCurrency } from "../orders/use_project_currency";
import { RecordsScreen } from "./records_kit";
import { Segmented, NumField as Num } from "./controls";
import { currency, defaultBundleConfig } from "./constants";

const KINDS = [
  { value: "bundle", label: "Bundle", defaultConfig: defaultBundleConfig },
];

// List-card summary line: "3 items · $120" (or "sum of items" when unpriced).
function summarize(r, code) {
  const c = r.config || {};
  const items = Array.isArray(c.items) ? c.items : [];
  const count = items.reduce((n, it) => n + (Number(it.qty) || 0), 0);
  const noun = count === 1 ? "item" : "items";
  const price =
    c.pricingMode === "fixed" ? currency(c.price, code) : "sum of items";
  return `${count} ${noun} · ${price}`;
}

// --- Edit sections ----------------------------------------------------------
// records_kit renders each as an element, so the items section can fetch the
// project's tickets with its own hooks.

function BundleItemsSection({ config, setConfig }) {
  const { projectId } = useProject();
  const [tickets, setTickets] = useState([]);
  const set = (patch) => setConfig({ ...config, ...patch });
  const items = Array.isArray(config.items) ? config.items : [];
  // Tickets already chosen in the bundle — hidden from the other item pickers.
  const usedIds = new Set(items.map((it) => it.ticketTypeId).filter(Boolean));

  useEffect(() => {
    let alive = true;
    listRecords(projectId, "ticket_type").then((rows) => {
      if (alive) setTickets(rows ?? []);
    });
    return () => {
      alive = false;
    };
  }, [projectId]);

  const ticketName = useMemo(() => {
    const map = {};
    for (const t of tickets) map[t.id] = t.name;
    return map;
  }, [tickets]);

  const setItem = (idx, patch) =>
    set({ items: items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) });
  const addItem = () =>
    set({ items: [...items, { ticketTypeId: "", qty: 1 }] });
  const removeItem = (idx) =>
    set({ items: items.filter((_, i) => i !== idx) });

  return (
    <div className="space-y-4">
      {items.length ? (
        <div className="space-y-3">
          {items.map((it, idx) => {
            const available = tickets.filter(
              (t) => t.id === it.ticketTypeId || !usedIds.has(t.id),
            );
            return (
              <div
                key={idx}
                className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface-card p-3"
              >
                <Field label="Ticket" className="min-w-[12rem] flex-1">
                  <Select
                    value={it.ticketTypeId || ""}
                    onValueChange={(v) => setItem(idx, { ticketTypeId: v })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Pick a ticket…" />
                    </SelectTrigger>
                    <SelectContent>
                      {available.length ? (
                        available.map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            {t.name}
                          </SelectItem>
                        ))
                      ) : (
                        <SelectItem value="none" disabled>
                          {tickets.length
                            ? "All tickets added"
                            : "No tickets yet"}
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </Field>
                <Num
                  label="Qty"
                  value={it.qty ?? 1}
                  onChange={(v) => setItem(idx, { qty: v })}
                  min={1}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${ticketName[it.ticketTypeId] || "item"}`}
                  onClick={() => removeItem(idx)}
                  className="mb-1 text-red-700 dark:text-red-300 hover:bg-red-500/10 hover:text-red-700 dark:hover:text-red-300"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-text-secondary">
          No items yet — add the tickets this bundle includes.
        </p>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={addItem}
        className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
      >
        <Plus className="h-4 w-4" /> Add Item
      </Button>
      <p className="text-xs text-text-secondary">
        Manage the tickets themselves under Tickets → Ticket Types.
      </p>
    </div>
  );
}

function BundlePricingSection({ config, setConfig }) {
  const code = useProjectCurrency();
  const set = (patch) => setConfig({ ...config, ...patch });

  return (
    <div className="space-y-4">
      <Field
        label="Pricing mode"
        hint="Charge one bundle price, or the sum of the included tickets."
      >
        <Segmented
          className="w-fit"
          value={config.pricingMode || "fixed"}
          onChange={(v) => set({ pricingMode: v })}
          options={[
            { value: "fixed", label: "Fixed price", icon: CircleDollarSign },
            { value: "sum", label: "Sum of items", icon: Sigma },
          ]}
        />
      </Field>
      {config.pricingMode !== "sum" ? (
        <Field label="Bundle price">
          <div className="flex items-center gap-1.5">
            <span className="text-sm text-text-secondary">{code.toUpperCase()}</span>
            <Input
              type="number"
              min={0}
              inputMode="decimal"
              value={config.price ?? 0}
              onChange={(e) => set({ price: Number(e.target.value) || 0 })}
              className="max-w-[10rem] tabular-nums"
              placeholder="0"
            />
          </div>
        </Field>
      ) : null}
    </div>
  );
}

function BundleDetailsSection({ config, setConfig }) {
  const set = (patch) => setConfig({ ...config, ...patch });

  return (
    <SectionCard bare>
      <Field
        label="Description"
        hint="Shown to buyers under the bundle name."
      >
        <Textarea
          rows={3}
          value={config.description || ""}
          onChange={(e) => set({ description: e.target.value })}
          placeholder="e.g. Weekend pass — entry to all three days plus the after-party."
        />
      </Field>
    </SectionCard>
  );
}

const SECTIONS = [
  {
    key: "items",
    label: "Bundle items",
    icon: Layers,
    desc: "The tickets sold together in this bundle.",
    render: BundleItemsSection,
  },
  {
    key: "pricing",
    label: "Pricing",
    icon: CircleDollarSign,
    desc: "Charge one bundle price, or the sum of the included tickets.",
    render: BundlePricingSection,
  },
  {
    key: "details",
    label: "Details",
    icon: AlignLeft,
    desc: "The description buyers see under the bundle name.",
    render: BundleDetailsSection,
  },
];

export function BundlesScreen() {
  const code = useProjectCurrency();
  return (
    <RecordsScreen
      module="bundle"
      title="Bundles"
      description="Several tickets sold together at one price. A bundle is on sale at every event that has a ticket of each type in it, unless that event switches bundles off."
      singular="bundle"
      icon={Package}
      kinds={KINDS}
      summarize={(r) => summarize(r, code)}
      sections={SECTIONS}
    />
  );
}

export default BundlesScreen;
