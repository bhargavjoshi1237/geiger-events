"use client";

import React from "react";
import { Minus, Plus, Ticket } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { menuTotal, slotsFor } from "@/lib/checkin/door_sale";
import { cn } from "@/lib/utils";

const leftText = (left) => (left === null ? "" : left > 0 ? `${left} left` : "Sold out");

// The tickets on sale with the server's prices. A ticket that can't be sold here says why instead of being left out.
export function TicketChoice({ menu, money, value, onChange }) {
  return (
    <div className="grid gap-2">
      {menu.tickets.map((t) => {
        const id = String(t.id);
        const slots = slotsFor(menu, t);
        // The cheapest entry time, since the label says "From" when they differ.
        const one = (slots.length ? slots : [null]).map((s) => menuTotal(t, s, 1)).filter(Boolean).sort((a, b) => a.total - b.total)[0];
        const off = Boolean(t.problem) || t.left === 0 || !one;
        const varies = new Set(slots.map((s) => s.delta)).size > 1;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            aria-pressed={id === value}
            disabled={off}
            className={cn(
              "flex min-h-14 items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors disabled:opacity-60",
              id === value ? "border-primary bg-primary/10" : "border-border bg-surface-card hover:border-border-strong",
            )}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <Ticket className="h-4 w-4 shrink-0 text-text-secondary" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{t.name}</span>
                {t.problem || t.left !== null ? <span className="block text-xs text-text-secondary">{t.problem || leftText(t.left)}</span> : null}
              </span>
            </span>
            {one && !t.problem ? <span className="shrink-0 text-sm tabular-nums text-text-secondary">{one.total > 0 ? `${varies ? "From " : ""}${money(one.total)}` : "Free"}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

// The entry time, for events that sell by time.
export function SlotSelect({ slots, value, onChange }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-11 w-full bg-surface-card" aria-label="Entry time">
        <SelectValue placeholder="Choose an entry time" />
      </SelectTrigger>
      <SelectContent>
        {slots.map((s) => (
          <SelectItem key={s.id} value={s.id} disabled={s.left === 0}>
            {[s.label, leftText(s.left)].filter(Boolean).join(" · ")}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function QuantityStepper({ value, max, onChange }) {
  return (
    <div className="flex items-center gap-3">
      <Button variant="outline" size="icon" className="h-11 w-11 border-border bg-transparent" onClick={() => onChange(value - 1)} disabled={value <= 1} aria-label="Fewer tickets">
        <Minus className="h-4 w-4" />
      </Button>
      <span className="w-8 text-center text-lg font-semibold tabular-nums text-foreground" aria-live="polite">{value}</span>
      <Button variant="outline" size="icon" className="h-11 w-11 border-border bg-transparent" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label="More tickets">
        <Plus className="h-4 w-4" />
      </Button>
    </div>
  );
}
