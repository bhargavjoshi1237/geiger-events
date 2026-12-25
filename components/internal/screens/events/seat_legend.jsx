"use client";

import { cn } from "@/lib/utils";

export const priceText = (formatPrice, price, several) => (several ? `from ${formatPrice(price)}` : formatPrice(price));

// A price level has the organiser's own colour.
export function Swatch({ hex, className }) {
  return <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full bg-border-strong", className)} style={hex ? { backgroundColor: hex } : undefined} />;
}

// The map says "you can buy this" with colour and the kind of chair with shape, so these two have no colour of their own.
const KINDS = [
  { key: "restricted", label: "Restricted view", className: "rounded-full border-2 border-text-secondary" },
  { key: "accessible", label: "Accessible", className: "rounded-[3px] bg-text-secondary" },
];

// Only what the map can't say by itself: the organiser's price levels, and the chairs drawn in another shape.
export function SeatLegend({ bands, kinds, formatPrice, className }) {
  const shapes = KINDS.filter(({ key }) => kinds?.[key]);
  if (!bands?.length && !shapes.length) return null;
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-background/90 px-2.5 py-1.5", className)}>
      {(bands ?? []).map((band) => (
        <li key={band.key} className="inline-flex min-w-0 items-center gap-1.5 text-xs">
          <Swatch hex={band.hex} className="h-2.5 w-2.5" />
          <span className="shrink-0 font-medium tabular-nums text-foreground">{priceText(formatPrice, band.price, band.several)}</span>
          {band.label ? <span className="truncate text-text-secondary">{band.label}</span> : null}
        </li>
      ))}
      {shapes.map(({ key, label, className: shape }) => (
        <li key={key} className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
          <span aria-hidden="true" className={cn("h-2.5 w-2.5 shrink-0", shape)} />
          {label}
        </li>
      ))}
    </ul>
  );
}
