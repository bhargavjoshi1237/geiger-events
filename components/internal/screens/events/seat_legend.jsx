"use client";

import { cn } from "@/lib/utils";

export const RESTRICTED_COLOR = "#b08d57";

export const priceText = (formatPrice, price, several) => (several ? `from ${formatPrice(price)}` : formatPrice(price));

// A price band has a class for its colour; a price level has the organiser's own hex.
export function Swatch({ band, className }) {
  return (
    <span
      aria-hidden="true"
      className={cn("h-2 w-2 shrink-0 rounded-full", band?.dot || (!band?.hex && "bg-border-strong"), className)}
      style={band?.hex && !band.dot ? { backgroundColor: band.hex } : undefined}
    />
  );
}

export function SeatLegend({ bands, hasRestricted, formatPrice }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {(bands ?? []).map((band) => (
        <li key={band.key} className="inline-flex min-w-0 items-center gap-1.5 text-xs text-text-secondary">
          <Swatch band={band} />
          <span className="shrink-0 tabular-nums">{priceText(formatPrice, band.price, band.several)}</span>
          {band.label ? <span className="truncate text-text-tertiary">{band.label}</span> : null}
        </li>
      ))}
      {hasRestricted ? (
        <li className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
          <Swatch band={{ hex: RESTRICTED_COLOR }} />
          Restricted view
        </li>
      ) : null}
    </ul>
  );
}
