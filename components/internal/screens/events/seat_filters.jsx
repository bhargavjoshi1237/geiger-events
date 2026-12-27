"use client";

import { ArrowLeft, Theater } from "lucide-react";

import { Checkbox, Popover, PopoverContent, PopoverTrigger, Slider } from "@geiger/ui";
import { cn } from "@/lib/utils";

import { Swatch, priceText } from "./seat_legend";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

function Pill({ active, className, ...props }) {
  return (
    <button
      type="button"
      className={cn(
        "flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium tabular-nums transition-colors",
        active ? "border-foreground bg-foreground text-background" : "border-border-strong bg-background text-foreground hover:bg-surface-hover",
        FOCUS,
        className,
      )}
      {...props}
    />
  );
}

function PillMenu({ label, active, title, align = "start", className, children }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Pill active={active} className={className}>
          {label}
        </Pill>
      </PopoverTrigger>
      <PopoverContent align={align} className="w-64 space-y-3">
        <p className="text-sm font-medium text-foreground">{title}</p>
        {children}
      </PopoverContent>
    </Popover>
  );
}

function PartyMenu({ quantity, max, onChange }) {
  return (
    <PillMenu active label={`${quantity} ${quantity === 1 ? "seat" : "seats"}`} title="Seats together">
      <div className="grid grid-cols-5 gap-1.5">
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={n === quantity}
            aria-label={`${n} ${n === 1 ? "seat" : "seats"}`}
            onClick={() => onChange(n)}
            className={cn(
              "h-9 rounded-md border text-sm font-medium tabular-nums transition-colors",
              n === quantity ? "border-foreground bg-foreground text-background" : "border-border text-foreground hover:bg-surface-hover",
              FOCUS,
            )}
          >
            {n}
          </button>
        ))}
      </div>
    </PillMenu>
  );
}

// The slider moves in round amounts, at least twenty of them from end to end.
const priceStep = ({ min, max }) => [100, 50, 25, 10, 5, 1].find((step) => (max - min) / step >= 20) ?? 0.01;

function PriceMenu({ range, maxPrice, onChange, formatPrice }) {
  return (
    <PillMenu active={maxPrice !== null} label={maxPrice === null ? "Price" : `Up to ${formatPrice(maxPrice)}`} title="Highest price">
      <Slider
        min={range.min}
        max={range.max}
        step={priceStep(range)}
        value={[maxPrice ?? range.max]}
        onValueChange={([value]) => onChange(value >= range.max ? null : value)}
        aria-label="Highest price"
      />
      <p className="flex justify-between text-xs tabular-nums text-text-secondary">
        <span>{formatPrice(range.min)}</span>
        <span className="font-medium text-foreground">{maxPrice === null ? "Any price" : formatPrice(maxPrice)}</span>
        <span>{formatPrice(range.max)}</span>
      </p>
    </PillMenu>
  );
}

function KindMenu({ kinds, hidden, onChange, formatPrice }) {
  const shown = kinds.length - kinds.filter((kind) => hidden.has(kind.key)).length;
  const toggle = (key) => {
    const next = new Set(hidden);
    if (!next.delete(key)) next.add(key);
    onChange(next);
  };
  return (
    <PillMenu
      active={shown < kinds.length}
      label={shown < kinds.length ? `${shown} of ${kinds.length} tickets` : "Ticket types"}
      title="Ticket types"
      align="end"
    >
      <ul className="scrollbar-subtle -mx-1 max-h-64 overflow-y-auto">
        {kinds.map((kind) => (
          <li key={kind.key}>
            <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-2 text-sm hover:bg-surface-hover">
              <Checkbox checked={!hidden.has(kind.key)} onCheckedChange={() => toggle(kind.key)} />
              {kind.color ? <Swatch hex={kind.color} /> : null}
              <span className="min-w-0 flex-1 truncate text-foreground">{kind.name || "Ticket"}</span>
              <span className="shrink-0 text-xs tabular-nums text-text-secondary">{priceText(formatPrice, kind.price, kind.several)}</span>
            </label>
          </li>
        ))}
      </ul>
    </PillMenu>
  );
}

// What the buyer is looking for, in the top corners of the map so its middle stays clear. Each control only shows when there's a choice to make;
// `onView` opens the view from a chosen seat, where there is one.
export function SeatFilters({ onBack, busy, quantity, onQuantityChange, maxQuantity, range, maxPrice, onMaxPriceChange, kinds, hidden, onHiddenChange, onView, formatPrice }) {
  const hasKinds = kinds.length > 1;
  return (
    <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-wrap gap-2 [&>*]:pointer-events-auto">
      {onBack ? (
        <Pill onClick={onBack} disabled={busy} aria-label="Back" title="Back" className="w-9 justify-center px-0">
          <ArrowLeft className="h-4 w-4" />
        </Pill>
      ) : null}
      {onQuantityChange ? <PartyMenu quantity={quantity} max={maxQuantity} onChange={onQuantityChange} /> : null}
      {range.max > range.min ? <PriceMenu range={range} maxPrice={maxPrice} onChange={onMaxPriceChange} formatPrice={formatPrice} /> : null}
      <div className="ml-auto flex gap-2">
        {/* On the left, so Ticket types stays where it is when this appears. */}
        {onView ? (
          <Pill onClick={onView} aria-label="See the view from your seat" title="See the view from your seat" className="w-9 justify-center px-0">
            <Theater className="h-4 w-4" />
          </Pill>
        ) : null}
        {hasKinds ? <KindMenu kinds={kinds} hidden={hidden} onChange={onHiddenChange} formatPrice={formatPrice} /> : null}
      </div>
    </div>
  );
}
