"use client";

import React, { useMemo } from "react";
import { Accessibility, Check, ChevronRight, EyeOff, Star, Ticket } from "lucide-react";

import {
  Button,
  SegmentedTabs,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Slider,
} from "@geiger/ui";
import { cn } from "@/lib/utils";
import { OFFER_SORTS } from "@/lib/seating/offers";

import { Swatch, priceText } from "./seat_legend";
import { SectionView } from "./section_view";

export function VenueThumb({ sections, field, aspect, highlightId, className }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative block shrink-0 overflow-hidden rounded border border-border bg-background",
        className,
      )}
      style={{ aspectRatio: aspect }}
    >
      {field && field.shape !== "none" ? (
        <span
          className="absolute rounded-[1px] bg-surface-strong"
          style={{
            left: `${field.x}%`,
            top: `${field.y}%`,
            width: `${field.width}%`,
            height: `${field.height}%`,
          }}
        />
      ) : null}
      {sections.map((s) => (
        <span
          key={s.id}
          className={cn(
            "absolute rounded-[1px]",
            s.id === highlightId ? "bg-primary" : "bg-border-strong/70",
          )}
          style={{
            left: `${s.x}%`,
            top: `${s.y}%`,
            width: `${s.width}%`,
            height: `${s.height}%`,
            transform: s.rotation ? `rotate(${s.rotation}deg)` : undefined,
          }}
        />
      ))}
    </span>
  );
}

function qualityBadge(score) {
  if (score >= 0.8)
    return { label: "Prime", tone: "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" };
  if (score >= 0.6)
    return { label: "Great view", tone: "border-teal-500/25 bg-teal-500/10 text-teal-700 dark:text-teal-300" };
  if (score >= 0.4)
    return { label: "Good view", tone: "border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300" };
  return null;
}

function QualityBadge({ score }) {
  const badge = qualityBadge(score ?? 0);
  if (!badge) return null;
  return (
    <span
      className={cn(
        "shrink-0 rounded-full border px-1.5 py-px text-[11px] font-medium leading-4",
        badge.tone,
      )}
    >
      {badge.label}
    </span>
  );
}

function RestrictedBadge() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/10 px-1.5 py-px text-[11px] font-medium leading-4 text-amber-700 dark:text-amber-400">
      <EyeOff className="h-3 w-3" />
      Restricted view
    </span>
  );
}

// What the organiser wrote about the seats an offer picks. The selection bar has the whole of a long one.
function OfferNote({ note }) {
  if (!note) return null;
  return <span className="mt-0.5 line-clamp-3 break-words text-xs text-text-secondary">{note}</span>;
}

function availability(offer, quantity) {
  if (!offer.fits) return `${offer.available} open · not together`;
  if (offer.strands) return `${offer.available} open · leaves one alone`;
  return quantity > 1 ? `${quantity} together · ${offer.available} open` : `${offer.available} open`;
}

// What a row sells as: its price level, or the ticket of a section outside every level.
const offerKind = (offer) => offer.level?.name || offer.ticketName;

const tinted = (accent) => (accent ? { color: accent } : undefined);

// Price lives on the section header, so a row only says what's open. In a section with several price levels, each row names its own.
function OfferRow({ offer, note, selected, onSelect, quantity, accent, showLevel, color, formatPrice }) {
  const good = offer.fits && !offer.strands;
  const open = (
    <span
      className={cn(
        "min-w-0 truncate text-xs tabular-nums",
        good ? "text-text-tertiary" : "text-amber-600 dark:text-amber-400",
      )}
    >
      {availability(offer, quantity)}
    </span>
  );
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(offer)}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "group flex w-full items-center gap-2 py-2 pl-7 pr-3 text-left transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
          selected ? "bg-surface-active" : "hover:bg-surface-hover",
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="shrink-0 text-sm font-medium text-foreground">Row {offer.rowLabel}</span>
            {offer.restricted ? <RestrictedBadge /> : <QualityBadge score={offer.quality} />}
            {showLevel ? (
              <span className="ml-auto shrink-0 pl-2 text-xs font-semibold tabular-nums text-foreground">
                {priceText(formatPrice, offer.price, offer.several)}
              </span>
            ) : (
              <span className="ml-auto flex min-w-0 pl-2">{open}</span>
            )}
          </span>
          {showLevel ? (
            <span className="mt-0.5 flex items-center gap-1.5">
              <Swatch band={{ hex: color }} />
              <span className="min-w-0 truncate text-xs text-text-secondary">{offerKind(offer)}</span>
              <span className="ml-auto shrink-0 pl-2">{open}</span>
            </span>
          ) : null}
          <OfferNote note={note} />
        </span>
        {selected ? (
          <Check className="h-3.5 w-3.5 shrink-0 text-primary" style={tinted(accent)} />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-tertiary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
        )}
      </button>
    </li>
  );
}

// A standing zone sells by number: choosing one opens the quantity control in the selection bar.
function ZoneRow({ zone, section, selected, onSelect, formatPrice, accent, band }) {
  const soldOut = zone.left < 1;
  return (
    <li className={selected ? "bg-surface-active" : undefined}>
      <button
        type="button"
        onClick={() => onSelect(zone)}
        disabled={soldOut}
        aria-pressed={selected}
        className={cn(
          "group flex w-full items-center gap-2 px-3 py-2 text-left transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
          "disabled:cursor-not-allowed disabled:opacity-60",
          !selected && "enabled:hover:bg-surface-hover",
        )}
      >
        <Swatch band={band} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{zone.name}</span>
          <span className="block truncate text-xs tabular-nums text-text-tertiary">
            {[zone.ticketName, soldOut ? "Sold out" : `${zone.left} left`].filter(Boolean).join(" · ")}
          </span>
        </span>
        <span className="shrink-0 text-xs font-semibold tabular-nums text-foreground">
          {formatPrice(zone.price)}
        </span>
        {selected ? (
          <Check className="h-3.5 w-3.5 shrink-0 text-primary" style={tinted(accent)} />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-tertiary" />
        )}
      </button>
      <SectionView section={section} className="mb-2 ml-7" />
    </li>
  );
}

// The photo's button sits under the card's own, so opening the photo doesn't choose the seats.
function BestValue({ offer, note, section, selected, onSelect, formatPrice, quantity, accent }) {
  if (!offer) return null;
  return (
    <div className="border-b border-border p-3">
      <div
        className={cn(
          "rounded-lg border bg-surface-card transition-colors",
          selected ? "border-border-strong" : "border-border has-[>.group:hover]:border-border-strong",
        )}
      >
        <button
          type="button"
          onClick={() => onSelect(offer)}
          aria-current={selected ? "true" : undefined}
          className={cn(
            "group flex w-full items-center gap-3 rounded-[inherit] p-2.5 text-left transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
            !selected && "hover:bg-surface-hover",
          )}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface-active">
            <Star className="h-4 w-4 text-primary" style={tinted(accent)} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-text-tertiary">
              Best available
            </span>
            <span className="mt-0.5 block truncate text-sm font-medium text-foreground">
              Sec {offer.sectionName} · Row {offer.rowLabel}
            </span>
            <span className="block truncate text-xs tabular-nums text-text-tertiary">
              {[offer.level?.name, availability(offer, quantity)].filter(Boolean).join(" · ")}
            </span>
            {offer.restricted ? (
              <span className="mt-1 block">
                <RestrictedBadge />
              </span>
            ) : null}
            <OfferNote note={note} />
          </span>
          <span className="flex shrink-0 items-center gap-1">
            <span className="text-sm font-semibold tabular-nums text-foreground">
              {priceText(formatPrice, offer.price, offer.several)}
            </span>
            {selected ? (
              <Check className="h-4 w-4 text-primary" style={tinted(accent)} />
            ) : (
              <ChevronRight className="h-4 w-4 text-text-tertiary transition-transform group-hover:translate-x-0.5" />
            )}
          </span>
        </button>
        <SectionView section={section} className="mb-2.5 ml-[3.625rem]" />
      </div>
    </div>
  );
}

// `noteOf` gives the notes on the seats an offer would pick, "" when there are none.
export function SeatOffers({
  sections,
  offers,
  noteOf,
  zones = [],
  selectedZoneId = null,
  onSelectZone,
  sort,
  onSortChange,
  maxPrice,
  priceRange,
  onMaxPriceChange,
  accessibleOnly,
  onAccessibleChange,
  quantity,
  onQuantityChange,
  maxQuantity = 8,
  bestOffer,
  selectedOfferId,
  onSelectOffer,
  formatPrice,
  colorBySectionId,
  colorOf,
  accent,
}) {
  const hasRange = priceRange.max > priceRange.min;
  const priceStep = hasRange
    ? Math.max(0.01, Math.round(((priceRange.max - priceRange.min) / 100) * 100) / 100)
    : 1;

  const groups = useMemo(() => {
    const bySection = new Map();
    for (const offer of offers) {
      const group = bySection.get(offer.sectionId);
      if (group) {
        group.offers.push(offer);
        group.low = Math.min(group.low, offer.price);
        group.high = Math.max(group.high, offer.price);
        group.several ||= offer.several;
        group.mixed ||= offer.level?.id !== group.offers[0].level?.id;
      } else
        bySection.set(offer.sectionId, {
          id: offer.sectionId,
          name: offer.sectionName,
          kind: offerKind(offer),
          low: offer.price,
          high: offer.price,
          several: offer.several,
          mixed: false,
          offers: [offer],
        });
    }
    return [...bySection.values()];
  }, [offers]);
  const sectionById = useMemo(() => new Map(sections.map((s) => [s.id, s])), [sections]);
  // A row that mixes price levels has an offer for each.
  const rowCount = new Set(offers.map((offer) => `${offer.sectionId}::${offer.rowLabel}`)).size;

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b border-border p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-tertiary">
            {zones.length ? "On sale" : "Rows on sale"}
          </h2>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={accessibleOnly}
            onClick={() => onAccessibleChange(!accessibleOnly)}
            className={cn(
              "h-7 border px-2 text-text-secondary hover:bg-surface-active hover:text-foreground",
              accessibleOnly
                ? "border-border-strong bg-surface-active text-foreground"
                : "border-border",
            )}
          >
            <Accessibility className="h-3.5 w-3.5" />
            Accessible
          </Button>
        </div>

        {onQuantityChange ? (
          <Select value={String(quantity)} onValueChange={(v) => onQuantityChange(Number(v) || 1)}>
            <SelectTrigger aria-label="How many seats together">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: maxQuantity }, (_, i) => i + 1).map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} {n === 1 ? "seat" : "seats together"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        <SegmentedTabs
          tabs={OFFER_SORTS}
          value={sort}
          onChange={onSortChange}
          fullWidth
          buttonClassName="px-2"
        />

        {hasRange ? (
          <div className="flex items-center gap-3">
            <span className="shrink-0 text-xs tabular-nums text-text-tertiary">
              {formatPrice(priceRange.min)}
            </span>
            <Slider
              min={priceRange.min}
              max={priceRange.max}
              step={priceStep}
              value={[maxPrice ?? priceRange.max]}
              onValueChange={([v]) =>
                onMaxPriceChange(v >= priceRange.max ? null : v)
              }
              aria-label="Maximum price"
              className="flex-1"
            />
            <span
              className={cn(
                "shrink-0 text-xs font-medium tabular-nums",
                maxPrice === null ? "text-text-tertiary" : "text-primary",
              )}
              style={maxPrice !== null ? tinted(accent) : undefined}
            >
              {maxPrice === null ? `${formatPrice(priceRange.max)}+` : formatPrice(maxPrice)}
            </span>
          </div>
        ) : null}
      </div>

      {offers.length + zones.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface-active">
            <Ticket className="h-5 w-5 text-text-tertiary" />
          </span>
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">Nothing at this price</p>
            <p className="text-xs text-text-tertiary">
              {accessibleOnly
                ? "No accessible rows match these filters. Widen the price or turn the filter off."
                : "No rows match these filters. Try raising the price ceiling."}
            </p>
          </div>
          {(maxPrice !== null || accessibleOnly) && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                onMaxPriceChange(null);
                onAccessibleChange(false);
              }}
              className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
            >
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <>
          {/* With a single row the card would only repeat the list. */}
          {offers.length > 1 ? (
            <BestValue
              offer={bestOffer}
              note={bestOffer ? noteOf(bestOffer) : ""}
              section={sectionById.get(bestOffer?.sectionId)}
              selected={bestOffer?.id === selectedOfferId}
              onSelect={onSelectOffer}
              formatPrice={formatPrice}
              quantity={quantity}
              accent={accent}
            />
          ) : null}

          <div className="flex-1 lg:overflow-y-auto">
            {zones.length ? (
              <section className="border-b border-border/60 pb-1 last:border-b-0">
                <h3 className="px-3 pb-1 pt-2.5 text-xs font-semibold text-foreground">Standing</h3>
                <ul>
                  {zones.map((zone) => (
                    <ZoneRow
                      key={zone.id}
                      zone={zone}
                      section={sectionById.get(zone.id)}
                      selected={zone.id === selectedZoneId}
                      onSelect={onSelectZone}
                      formatPrice={formatPrice}
                      accent={accent}
                      band={colorBySectionId?.[zone.id]}
                    />
                  ))}
                </ul>
              </section>
            ) : null}
            {groups.map((group) => (
              <section key={group.id} className="border-b border-border/60 pb-1 last:border-b-0">
                <div className="sticky top-0 z-10 flex items-center gap-2 bg-surface-subtle/95 px-3 pb-1 pt-2.5 backdrop-blur">
                  <h3 className="flex min-w-0 items-center gap-2">
                    <Swatch band={colorBySectionId?.[group.id]} />
                    <span className="min-w-0 break-words text-xs font-semibold text-foreground">
                      Sec {group.name}
                    </span>
                    {group.kind && !group.mixed ? (
                      <span className="min-w-0 shrink-[999] truncate text-xs text-text-tertiary">
                        {group.kind}
                      </span>
                    ) : null}
                  </h3>
                  <SectionView section={sectionById.get(group.id)} />
                  <span className="ml-auto shrink-0 pl-2 text-xs font-semibold tabular-nums text-foreground">
                    {priceText(formatPrice, group.low, group.several || group.low !== group.high)}
                  </span>
                </div>
                <ul>
                  {group.offers.map((offer) => (
                    <OfferRow
                      key={offer.id}
                      offer={offer}
                      note={noteOf(offer)}
                      quantity={quantity}
                      selected={offer.id === selectedOfferId}
                      onSelect={onSelectOffer}
                      accent={accent}
                      showLevel={group.mixed}
                      color={offer.level?.color ?? colorOf?.(offer)}
                      formatPrice={formatPrice}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {offers.length ? (
            <p className="flex items-center gap-1.5 border-t border-border bg-surface-subtle px-3 py-2 text-[11px] text-text-tertiary">
              <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
              <span className="tabular-nums">
                {rowCount} row{rowCount === 1 ? "" : "s"} across {groups.length} section
                {groups.length === 1 ? "" : "s"}
              </span>
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

export default SeatOffers;
