"use client";

import React, { useId, useMemo, useState } from "react";
import { Accessibility } from "lucide-react";

import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui";
import { cn } from "@/lib/utils";
import { OFFER_SORTS } from "@/lib/seating/offers";
import { sectionTitle } from "@/lib/seating/seat_labels";

import { Swatch, priceText } from "./seat_legend";
import { SectionView } from "./section_view";

// An arena has over a thousand rows, so the list draws this many and adds more as the buyer nears its end.
const PAGE = 60;

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Why a row can't be taken as it is, or "" when it can.
const rowProblem = (offer, party) => (!offer.fits ? `No ${party} together` : offer.strands ? "Leaves one seat alone" : "");

// What a row sells as: its price level, or the ticket of a section outside every level.
const offerKind = (offer) => offer.level?.name || offer.ticketName;

const WARN = "text-amber-700 dark:text-amber-400";

// The venue in small with one section picked out. The rest of it is drawn once and shared, so a list of hundreds stays light.
function VenueThumb({ picture, venueId, sectionId, color }) {
  const spot = picture.spotById.get(sectionId);
  return (
    <svg viewBox={picture.box} aria-hidden="true" className="h-14 w-[4.5rem] shrink-0">
      <use href={`#${venueId}`} />
      <path d={picture.pathById.get(sectionId)} fill={color || "currentColor"} />
      {spot ? (
        <g transform={`translate(${spot[0].toFixed(1)} ${spot[1].toFixed(1)}) scale(${(picture.bounds.width / 62).toFixed(3)})`}>
          <path d="M0 0C-4-5-6.5-8-6.5-12A6.5 6.5 0 1 1 6.5-12C6.5-8 4-5 0 0Z" className="fill-foreground stroke-background" strokeWidth="1.2" />
          <circle cy="-12" r="2.3" className="fill-background" />
        </g>
      ) : null}
    </svg>
  );
}

// `note` is what the organiser wrote about the seats it picks, and `view` the section when its photo goes here. The photo's button sits
// under the row's own, so opening it doesn't choose the seats.
function ResultRow({ picture, venueId, sectionId, color, title, detail, note, view, warning, price, left, selected, accent, label, ...props }) {
  return (
    <li className="border-b border-border last:border-b-0" style={selected ? { boxShadow: `inset 3px 0 0 ${accent || "var(--primary)"}` } : undefined}>
      <button
        type="button"
        aria-label={label}
        className={cn(
          "flex w-full items-center gap-4 px-4 py-3.5 text-left transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
          "disabled:cursor-not-allowed disabled:opacity-60",
          !selected && "enabled:hover:bg-surface-hover",
        )}
        {...props}
      >
        <VenueThumb picture={picture} venueId={venueId} sectionId={sectionId} color={color} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">{title}</span>
          <span className="mt-0.5 block truncate text-sm text-text-secondary">{detail}</span>
          {warning ? <span className={cn("mt-0.5 block truncate text-xs", WARN)}>{warning}</span> : null}
          {note ? <span className="mt-0.5 line-clamp-3 break-words text-xs text-text-secondary">{note}</span> : null}
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <span className="block text-sm font-semibold text-foreground">{price}</span>
          <span className="mt-0.5 block text-xs text-text-tertiary">{left}</span>
        </span>
      </button>
      <SectionView section={view} className="mb-3 ml-[6.5rem]" />
    </li>
  );
}

function OfferRow({ offer, best, note, party, formatPrice, onSelect, selected, ...rest }) {
  const kind = offerKind(offer);
  const price = priceText(formatPrice, offer.price, offer.several);
  const warning = [rowProblem(offer, party), offer.restricted ? "Restricted view" : ""].filter(Boolean).join(" · ");
  const title = `${sectionTitle(offer.sectionName)} · Row ${offer.rowLabel}`;
  return (
    <ResultRow
      {...rest}
      sectionId={offer.sectionId}
      selected={selected}
      aria-current={selected ? "true" : undefined}
      onClick={() => onSelect(offer)}
      title={title}
      detail={
        <>
          {offer.level ? <Swatch hex={offer.level.color} className="mr-1.5 inline-block" /> : null}
          {[best ? "Best available" : "", offer.accessible ? "Accessible" : "", kind].filter(Boolean).join(" · ")}
        </>
      }
      note={note}
      warning={warning}
      price={price}
      left={`${offer.available} left`}
      label={[title, best ? "best available" : "", kind, offer.accessible ? "accessible seats" : "", warning, note, `${plural(offer.available, "seat")} left`, price].filter(Boolean).join(", ")}
    />
  );
}

// A standing zone sells by number: choosing one opens the quantity control in the order panel.
function ZoneRow({ zone, selected, onSelect, formatPrice, ...rest }) {
  const soldOut = zone.left < 1;
  const price = formatPrice(zone.price);
  const left = soldOut ? "Sold out" : `${zone.left} left`;
  return (
    <ResultRow
      {...rest}
      sectionId={zone.id}
      selected={selected}
      aria-pressed={selected}
      disabled={soldOut}
      onClick={() => onSelect(zone)}
      title={zone.name}
      detail={["Standing", zone.ticketName].filter(Boolean).join(" · ")}
      price={price}
      left={left}
      label={[zone.name, "standing", zone.ticketName, left, price].filter(Boolean).join(", ")}
    />
  );
}

// Everything the buyer can take, a row at a time. `picture` is the venue as SVG paths, from venuePicture(); `noteOf` gives the notes on
// the seats an offer would pick, "" when there are none.
export function SeatOffers({
  sections,
  offers,
  noteOf,
  zones = [],
  picture,
  selectedZoneId = null,
  onSelectZone,
  sort,
  onSortChange,
  hasAccessible,
  accessibleOnly,
  onAccessibleChange,
  filtered,
  onClearFilters,
  party = 1,
  bestOfferId = null,
  selectedOfferId,
  onSelectOffer,
  formatPrice,
  colorBySectionId,
  accent,
}) {
  const venueId = useId();
  const [shown, setShown] = useState(PAGE);
  const shared = { picture, venueId, formatPrice, accent };
  // A section's photo is offered once, on the first of its rows in the list.
  const firstIn = useMemo(() => {
    const photos = new Map(sections.filter((section) => section.viewUrl).map((section) => [section.id, section]));
    const byOffer = new Map();
    for (const offer of offers) {
      if (!photos.size) break;
      if (!photos.has(offer.sectionId)) continue;
      byOffer.set(offer.id, photos.get(offer.sectionId));
      photos.delete(offer.sectionId);
    }
    return byOffer;
  }, [sections, offers]);
  // A row that mixes price levels has an offer for each.
  const rowCount = new Set(offers.map((offer) => `${offer.sectionId}::${offer.rowLabel}`)).size;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
        <h2 aria-live="polite" className="truncate text-sm font-semibold tabular-nums text-foreground">
          {rowCount ? `${plural(rowCount, "row")} available` : zones.length ? "Standing" : "No seats"}
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          {hasAccessible || accessibleOnly ? (
            <Button
              type="button"
              size="icon-sm"
              variant={accessibleOnly ? "default" : "outline"}
              aria-pressed={accessibleOnly}
              aria-label="Accessible seats only"
              title={accessibleOnly ? "Show every seat" : "Accessible seats only"}
              onClick={() => onAccessibleChange(!accessibleOnly)}
            >
              <Accessibility className="h-4 w-4" />
            </Button>
          ) : null}
          {offers.length > 1 ? (
            <Select value={sort} onValueChange={onSortChange}>
              <SelectTrigger size="sm" aria-label="Sort rows by" className="w-auto text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {OFFER_SORTS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
      </div>

      {offers.length + zones.length === 0 ? (
        <div className="space-y-3 px-4 py-5">
          <p className="text-sm text-text-secondary">
            {filtered ? "Nothing left matches your filters." : "There are no seats left to choose from."}
          </p>
          {filtered ? (
            <Button type="button" size="sm" variant="outline" onClick={onClearFilters}>
              Clear Filters
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <svg aria-hidden="true" className="absolute h-0 w-0">
            <defs>
              <g id={venueId}>
                <path d={[...picture.pathById.values()].join("")} className="fill-foreground/20" />
                <path d={picture.stage} className="fill-foreground/60" />
              </g>
            </defs>
          </svg>
          <ul
            className="scrollbar-subtle min-h-0 flex-1 overflow-y-auto"
            onScroll={({ currentTarget: list }) => {
              if (shown < offers.length && list.scrollHeight - list.scrollTop - list.clientHeight < 800) setShown(shown + PAGE);
            }}
          >
            {zones.map((zone) => (
              <ZoneRow
                key={zone.id}
                {...shared}
                zone={zone}
                view={sections.find((section) => section.id === zone.id)}
                selected={zone.id === selectedZoneId}
                onSelect={onSelectZone}
                color={colorBySectionId?.[zone.id]?.hex}
              />
            ))}
            {offers.slice(0, shown).map((offer) => (
              <OfferRow
                key={offer.id}
                {...shared}
                offer={offer}
                best={offers.length > 1 && offer.id === bestOfferId}
                note={noteOf(offer)}
                view={firstIn.get(offer.id)}
                party={party}
                selected={offer.id === selectedOfferId}
                onSelect={onSelectOffer}
                color={offer.level?.color ?? colorBySectionId?.[offer.sectionId]?.hex}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export default SeatOffers;
