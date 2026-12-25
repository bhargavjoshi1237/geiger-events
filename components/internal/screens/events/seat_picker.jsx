"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, MousePointer2 } from "lucide-react";

import { Button, LogoLoading } from "@geiger/ui";
import { currency } from "@/components/internal/screens/tickets/constants";
import { linesFromSeats } from "@/lib/orders/lines";
import { inAnyLevel } from "@/lib/seating/levels";
import { ticketForSeat } from "@/lib/seating/price_tiers";
import {
  ACCESSIBLE_KINDS,
  buildSeatOffers,
  filterOffers,
  offerPriceRange,
  sortOffers,
  suggestOffer,
} from "@/lib/seating/offers";
import { buildRowQuality } from "@/lib/seating/quality";
import { MAX_HELD_SEATS, isOnSale, isRestricted } from "@/lib/seating/seat_rules";
import { strandedMessage, strandedSeats } from "@/lib/seating/singles";
import { isStanding, ticketOnMap } from "@/lib/seating/zones";
import { maxOrderQty, orderLimitMessage } from "@/lib/events/group";
import {
  getEventSeating,
  holdSeats,
  releaseSeats,
  seatToken,
} from "@/lib/supabase/seating";

import { VenueChart } from "@/components/internal/shared/venue_chart";
import { measureSeatPitch } from "@/lib/seating/viewport";

import { useCountdown } from "./public_page/checkout/hold_countdown";
import { RESTRICTED_COLOR, SeatLegend, priceText } from "./seat_legend";
import { SeatOffers } from "./seat_offers";
import { SelectionBar } from "./seat_selection_bar";
import { chairWords, offerNote } from "./seat_words";
import { useSeatSales } from "./use_seat_sales";

const SEAT_COLORS = { restricted: RESTRICTED_COLOR, unavailable: "#242424" };
const CLICKABLE = new Set(["available", "selected", "accessible", "restricted"]);
const isClickable = (state) => CLICKABLE.has(state);

// Where the map is read and seats are held; a season ticket holds them at every event at once.
const ONE_EVENT = { load: getEventSeating, hold: holdSeats, release: releaseSeats };

const accentColor = (accent) =>
  (typeof accent === "string" ? accent : accent?.color) || null;

const NOTHING_TAKEN = new Set();
const rowOf = (seat) => `${seat.sectionId}::${seat.rowLabel}`;
// Whether choosing this offer takes its seats, or only shows its row for the buyer to pick from.
const picksSeats = (offer) => offer.fits && !offer.strands && offer.seatIds.length > 0;

export function SeatPicker({
  event,
  seating,
  mode: modeOverride = null,
  tickets = [],
  ticketId = null,
  requiredQty = 0,
  seatsOnly = false,
  initialParty = 1,
  initialSort = "best",
  onChange,
  accent,
  onConfirm,
  confirmLabel = "Reserve seats",
  onBack,
  releaseOnUnmount = false,
  initialSelection = null,
  source = ONE_EVENT,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(() => initialSelection?.seatIds ?? []);
  // The ticket the buyer chose for a seat, where its price level offers several.
  const [seatTickets, setSeatTickets] = useState(() => initialSelection?.seatTickets ?? {});
  const [expiresAt, setExpiresAt] = useState(() => initialSelection?.expiresAt ?? null);
  const [accessibleOnly, setAccessibleOnly] = useState(false);
  const [taken, setTaken] = useState(NOTHING_TAKEN);
  const [busy, setBusy] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [sort, setSort] = useState(initialSort);
  const [maxPrice, setMaxPrice] = useState(null);
  const [selectedOfferId, setSelectedOfferId] = useState(null);
  const [party, setParty] = useState(() => Math.max(1, initialParty));
  // The standing zone chosen instead of seats: { id, qty }.
  const [standing, setStanding] = useState(() => initialSelection?.standing ?? null);
  const chartRef = useRef(null);

  const mode = modeOverride || seating?.mode || "map-first";
  const holdMinutes = Number(seating?.holdMinutes) || 10;
  const [token] = useState(() => initialSelection?.token || seatToken());
  const tint = accentColor(accent);
  // Type-first buyers chose their quantity a step earlier.
  const fixedQty = requiredQty > 0;

  const onHoldExpire = useCallback(() => {
    setSelected([]);
    setSeatTickets({});
    setSelectedOfferId(null);
    setExpiresAt(null);
    onChange?.({
      seats: [],
      seatIds: [],
      seatTickets: {},
      lines: [],
      ticketId: null,
      price: 0,
      token,
      expiresAt: null,
      sections: [],
    });
    setReloadToken((t) => t + 1);
    toast.error("Your seats were released. Please pick again.");
  }, [onChange, token]);

  const secondsLeft = useCountdown(expiresAt, onHoldExpire);

  useEffect(() => {
    if (!event?.id) return undefined;
    let alive = true;
    source.load(event.id, { ownHoldsOpen: true, token }).then((result) => {
      if (!alive) return;
      setData(result);
      setTaken(result?.taken ?? NOTHING_TAKEN);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [event?.id, reloadToken, source, token]);

  useEffect(() => {
    if (!releaseOnUnmount) return undefined;
    return () => {
      if (event?.id && token) source.release(event.id, token);
    };
  }, [event?.id, token, releaseOnUnmount, source]);

  const ticketById = useMemo(() => {
    const map = new Map();
    for (const ticket of tickets) map.set(String(ticket.id), ticket);
    return map;
  }, [tickets]);
  const limitFor = (id) => Math.min(maxOrderQty(event, id), MAX_HELD_SEATS);

  // A buyer who may only take a chair sees standing sections as not on sale.
  const onSale = useMemo(() => {
    if (!seatsOnly || !data?.sections) return seating;
    const standing = new Set(data.sections.filter(isStanding).map((section) => section.id));
    return { ...seating, sectionTiers: Object.fromEntries(Object.entries(seating?.sectionTiers || {}).filter(([id]) => !standing.has(id))) };
  }, [seatsOnly, data, seating]);

  const { sections, seats, seatsById, sectionTiers, offered, saleOf, closedSectionIds, tiers, openings, zones } = useSeatSales({
    event,
    seating: onSale,
    data,
    taken,
    tickets,
    onlyTicketId: mode === "type-first" && ticketId ? ticketId : null,
  });
  const leveled = Boolean(tiers.colorOf);

  const ticketOfSeat = (seat, chosen = seatTickets) => ticketForSeat(saleOf(seat), chosen[seat.id]);

  // An order takes the smallest limit among its tickets.
  const limitOf = (ids, chosen) => {
    const picked = ids.map((id) => seatsById.get(id)).filter(Boolean);
    const ticketIds = new Set(picked.map((seat) => ticketOfSeat(seat, chosen)?.id));
    return Math.min(...[...ticketIds].map(limitFor));
  };

  const sectionMeta = (section) => {
    const mapped = Number(ticketById.get(String(sectionTiers[section.id]))?.price) || 0;
    if (isStanding(section)) {
      const left = zones.find((zone) => zone.id === section.id)?.left ?? 0;
      return { available: left, unit: "standing place", price: mapped ? currency(mapped) : null };
    }
    const own = openings.get(section.id);
    const price = own ? own.low : mapped;
    return { available: own?.open ?? 0, price: price || own?.several ? priceText(currency, price, own?.several) : null };
  };

  const seatState = (seat) => {
    if (selected.includes(seat.id)) return "selected";
    if (!isOnSale(seat) || !saleOf(seat)) return "unavailable";
    if (taken.has(seat.id)) return "sold";
    if (accessibleOnly && !ACCESSIBLE_KINDS.has(seat.kind)) return "filtered";
    if (ACCESSIBLE_KINDS.has(seat.kind)) return "accessible";
    return isRestricted(seat) ? "restricted" : "available";
  };

  // Accessible spaces and restricted views keep their own colours: those are things to know before choosing.
  const seatColorOf = leveled ? (seat, state) => (state === "available" ? tiers.colorOf(seat) : null) : undefined;

  const seatLabel = (seat, state) => {
    const sale = state === "unavailable" ? null : saleOf(seat);
    const chosen = state === "selected" ? ticketOfSeat(seat) : null;
    const price = chosen ? Number(chosen.price) || 0 : sale?.low;
    const several = !chosen && sale?.several;
    return [
      `Row ${seat.rowLabel} seat ${seat.seatLabel}`,
      ...chairWords(seat, state),
      sale?.level?.name ?? "",
      sale?.level && chosen ? chosen.name : "",
      price || several ? priceText(currency, price, several) : "",
    ]
      .filter(Boolean)
      .join(", ");
  };

  const report = (ids, expires = null, chosen = seatTickets) => {
    const picked = ids.map((id) => seatsById.get(id)).filter(Boolean);
    const sold = {};
    for (const seat of picked) {
      const ticket = ticketOfSeat(seat, chosen);
      if (ticket) sold[seat.id] = String(ticket.id);
    }
    const lines = linesFromSeats(Object.keys(sold), sold, tickets);
    const fallback = mode === "map-first" ? null : ticketById.get(String(ticketId));
    onChange?.({
      seats: picked,
      seatIds: ids,
      seatTickets: sold,
      lines,
      ticketId: lines[0]?.ticketId ?? fallback?.id ?? null,
      price: lines[0]?.price ?? (Number(fallback?.price) || 0),
      token,
      expiresAt: expires,
      sections,
    });
  };

  // Only the order changes, not the seats, so the hold stays as it is.
  const chooseTicket = (seatId, id) => {
    const chosen = { ...seatTickets, [seatId]: id };
    const limit = limitOf(selected, chosen);
    if (selected.length > limit) {
      toast.error(orderLimitMessage(limit));
      return;
    }
    setSeatTickets(chosen);
    report(selected, expiresAt, chosen);
  };

  // `together` is for a block from the list: half of it is no use to the buyer, so it's all or nothing.
  const applySelection = async (ids, { together = false } = {}) => {
    setBusy(true);
    const result = await source.hold(event.id, ids, token, holdMinutes);
    setBusy(false);

    if (!result) {
      toast.error("Couldn't hold those seats. Try again.");
      return;
    }

    if (result.rejected.length) {
      setTaken((prev) => new Set([...prev, ...result.rejected]));
      if (together && ids.length > 1) {
        await source.release(event.id, token);
        setStanding(null);
        setSelected([]);
        setSeatTickets({});
        setSelectedOfferId(null);
        setExpiresAt(null);
        report([]);
        toast.error("Someone just took part of that row. Please pick again.");
        return;
      }
      toast.error(
        result.rejected.length === 1
          ? "That seat was just taken."
          : `${result.rejected.length} of those seats were just taken.`,
      );
    }

    // A seat that was let go starts from its level's first ticket again if it's picked later.
    const chosen = Object.fromEntries(result.held.filter((id) => seatTickets[id]).map((id) => [id, seatTickets[id]]));
    setStanding(null);
    setSelected(result.held);
    setSeatTickets(chosen);
    setExpiresAt(result.held.length ? result.expiresAt : null);
    report(result.held, result.expiresAt, chosen);
  };

  // A standing place has no seat to hold, so it's only reserved when the order is booked.
  const pickStanding = (zone, wanted) => {
    if (busy || !zone) return;
    const limit = limitFor(zone.ticketId);
    const max = Math.min(limit, zone.left);
    if (max < 1) {
      toast.error(`${zone.name} is sold out.`);
      return;
    }
    if (fixedQty && requiredQty > max) {
      toast.error(
        requiredQty > limit ? orderLimitMessage(limit) : `${zone.name} has ${zone.left} place${zone.left === 1 ? "" : "s"} left.`,
      );
      return;
    }
    const qty = fixedQty ? requiredQty : Math.min(max, Math.max(1, wanted));
    if (selected.length) source.release(event.id, token);
    setSelected([]);
    setSeatTickets({});
    setSelectedOfferId(null);
    setExpiresAt(null);
    setStanding({ id: zone.id, qty });
    onChange?.({
      seats: [],
      seatIds: [],
      seatTickets: {},
      lines: [],
      ticketId: zone.ticketId,
      price: zone.price,
      token: null,
      expiresAt: null,
      sections,
      standing: { id: zone.id, name: zone.name, qty },
    });
  };

  const onSectionClick = (section) => {
    if (!isStanding(section)) return false;
    if (standing?.id !== section.id) pickStanding(zones.find((zone) => zone.id === section.id), party);
    return true;
  };

  const toggleSeat = (seat) => {
    if (busy) return;
    const isSelected = selected.includes(seat.id);
    let next = isSelected ? selected.filter((id) => id !== seat.id) : [...selected, seat.id];
    setSelectedOfferId(null);

    // A wheelchair space and its companion seat go together, when both can be bought here.
    if (!isSelected) {
      const partners = [seat.companionOf ? seatsById.get(seat.companionOf) : null];
      if (seat.kind === "wheelchair") partners.push(seats.find((s) => s.companionOf === seat.id));
      next = [...new Set([...next, ...partners.filter((s) => s && saleOf(s)).map((s) => s.id)])];
    }

    if (fixedQty && next.length > requiredQty) {
      toast.error(`You've chosen ${requiredQty} ticket${requiredQty > 1 ? "s" : ""}.`);
      return;
    }
    const limit = limitOf(next, seatTickets);
    if (!isSelected && next.length > limit) {
      toast.error(orderLimitMessage(limit));
      return;
    }

    if (next.length === 0) {
      setSelected([]);
      setSeatTickets({});
      setExpiresAt(null);
      source.release(event.id, token);
      report([]);
      return;
    }
    applySelection(next);
  };

  const partySize = fixedQty ? requiredQty : party;
  const onMap = (id) => ticketOnMap(sectionTiers, id) || inAnyLevel(seating, id);
  const topLimit = Math.max(1, ...tickets.filter((t) => onMap(t.id)).map((t) => limitFor(t.id)));

  const rowQuality = useMemo(
    () =>
      buildRowQuality({
        sections: data?.sections ?? [],
        seats: data?.seats ?? [],
        field: data?.field,
        aspect: data?.aspect,
      }),
    [data],
  );

  const allOffers = useMemo(
    () =>
      buildSeatOffers({
        sections: data?.sections ?? [],
        seats,
        taken,
        sectionTiers,
        levels: seating?.levels,
        paint: data?.paint,
        tickets: offered,
        aspect: data?.aspect,
        quantity: partySize,
        accessibleOnly,
        quality: rowQuality,
        noSingles: Boolean(seating?.noSingles),
      }),
    [data, seats, taken, sectionTiers, seating?.levels, seating?.noSingles, offered, partySize, accessibleOnly, rowQuality],
  );

  const range = useMemo(() => offerPriceRange([...allOffers, ...zones]), [allOffers, zones]);

  const seatPitch = useMemo(() => measureSeatPitch(seats, data?.aspect), [seats, data]);

  const visibleOffers = useMemo(
    () =>
      sortOffers(
        filterOffers(allOffers, { maxPrice: maxPrice >= range.max ? null : maxPrice }),
        sort,
      ),
    [allOffers, maxPrice, range.max, sort],
  );

  // Standing zones have no accessible spaces to show.
  const visibleZones = accessibleOnly
    ? []
    : zones.filter((zone) => maxPrice === null || maxPrice >= range.max || zone.price <= maxPrice);

  const bestOffer = suggestOffer(visibleOffers.filter((o) => partySize <= limitFor(o.ticketId)));

  // What to zoom to: the seats being picked, or the whole row when the buyer has to choose there themselves.
  const pickedBy = (offer) => (picksSeats(offer) ? offer.seatIds.map((id) => seatsById.get(id)).filter(Boolean) : []);
  const seatsOfOffer = (offer) => (picksSeats(offer) ? pickedBy(offer) : seats.filter((s) => rowOf(s) === rowOf(offer)));

  const chooseOffer = (offer) => {
    if (!offer || busy) return;
    const limit = limitFor(offer.ticketId);
    if (partySize > limit) {
      toast.error(orderLimitMessage(limit));
      return;
    }
    chartRef.current?.focusSeats(seatsOfOffer(offer));
    if (!picksSeats(offer)) {
      setSelectedOfferId(null);
      toast.error(
        offer.strands
          ? `Choosing ${partySize} in row ${offer.rowLabel} would leave a seat on its own. Pick from what's open.`
          : `Row ${offer.rowLabel} hasn't got ${partySize} together. Pick from what's open.`,
      );
      return;
    }
    setSelectedOfferId(offer.id);
    applySelection(offer.seatIds, { together: true });
  };

  const clearSelection = () => {
    if (selected.length) source.release(event.id, token);
    setSelected([]);
    setSeatTickets({});
    setStanding(null);
    setSelectedOfferId(null);
    setExpiresAt(null);
    report([]);
  };

  // The seat this choice would leave on its own, once it's a whole choice. Other people's seats aren't open; the buyer's own are.
  const loneSeat = useMemo(() => {
    if (!seating?.noSingles || !selected.length || (fixedQty && selected.length < requiredQty)) return "";
    const rows = new Set(selected.map((id) => seatsById.get(id)).filter(Boolean).map(rowOf));
    return strandedMessage(
      strandedSeats({
        seats: seats.filter((s) => s.active !== false && rows.has(rowOf(s))),
        sections,
        chosenIds: selected,
        isOpen: (s) => isOnSale(s) && !taken.has(s.id),
        aspect: data?.aspect,
      }),
    );
  }, [seating?.noSingles, selected, fixedQty, requiredQty, seats, seatsById, sections, taken, data?.aspect]);

  const picks = selected
    .map((id) => seatsById.get(id))
    .filter(Boolean)
    .map((seat) => ({ seat, sale: saleOf(seat), ticket: ticketOfSeat(seat) }));

  const confirm = () => {
    const gone = picks.find((pick) => !pick.ticket);
    if (gone) {
      toast.error(`Row ${gone.seat.rowLabel} seat ${gone.seat.seatLabel} isn't on sale any more. Tap it to let it go.`);
      return;
    }
    if (loneSeat) {
      toast.error(loneSeat);
      return;
    }
    onConfirm?.();
  };

  if (loading) {
    return (
      <div className="flex h-full min-h-48 items-center justify-center text-text-secondary">
        <LogoLoading size={40} />
      </div>
    );
  }

  if (!data) {
    return (
      <p className="flex h-full min-h-48 items-center justify-center text-center text-sm text-text-secondary">
        Seating isn&apos;t available for this event.
      </p>
    );
  }

  const zone = standing ? zones.find((z) => z.id === standing.id) : null;
  const total = zone
    ? zone.price * standing.qty
    : picks.reduce((sum, pick) => sum + (Number(pick.ticket?.price) || 0), 0);
  const hasRestricted = seats.some((seat) => isRestricted(seat) && Boolean(saleOf(seat)));

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {onBack ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={onBack}
              className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" /> Back
            </Button>
          ) : null}
          {/* Seats are coloured by price level, so what the colours mean stays in view while the buyer picks. */}
          {leveled ? <SeatLegend bands={tiers.legend} hasRestricted={hasRestricted} formatPrice={currency} /> : null}
        </div>

        <span className="hidden shrink-0 items-center gap-1.5 text-[11px] text-text-tertiary sm:inline-flex">
          <MousePointer2 className="h-3 w-3" />
          Drag to pan · scroll to zoom
        </span>
      </div>

      {/* On a phone the map and the list scroll together; side by side, only the list does. */}
      <div className="grid min-h-0 flex-1 overflow-y-auto overflow-x-hidden rounded-xl border border-border shadow-inner shadow-black/20 lg:overflow-hidden lg:grid-cols-[minmax(0,1fr)_22rem]">
        <VenueChart
          ref={chartRef}
          ambient
          className="min-h-[17rem] lg:min-h-0"
          sections={sections}
          seats={seats}
          field={data.field}
          aspect={data.aspect}
          seatPitch={seatPitch}
          seatState={seatState}
          seatColors={SEAT_COLORS}
          seatColorOf={seatColorOf}
          seatInteractive={isClickable}
          onSeatClick={toggleSeat}
          onSectionClick={onSectionClick}
          sectionMeta={sectionMeta}
          disabledSectionIds={closedSectionIds}
          seatLabel={seatLabel}
          colorBySectionId={tiers.colorBySectionId}
          formatPrice={currency}
        />

        <div className="min-h-[20rem] border-t border-border bg-surface-subtle lg:min-h-0 lg:overflow-hidden lg:border-l lg:border-t-0">
          <SeatOffers
            sections={sections}
            offers={visibleOffers}
            noteOf={(offer) => offerNote(pickedBy(offer))}
            zones={visibleZones}
            selectedZoneId={standing?.id ?? null}
            onSelectZone={(z) => pickStanding(z, party)}
            sort={sort}
            onSortChange={setSort}
            maxPrice={maxPrice}
            priceRange={range}
            onMaxPriceChange={setMaxPrice}
            accessibleOnly={accessibleOnly}
            onAccessibleChange={setAccessibleOnly}
            quantity={partySize}
            onQuantityChange={mode === "map-first" && !fixedQty ? setParty : undefined}
            maxQuantity={Math.min(topLimit, Math.max(10, party))}
            bestOffer={bestOffer}
            selectedOfferId={selectedOfferId}
            onSelectOffer={chooseOffer}
            formatPrice={currency}
            colorBySectionId={tiers.colorBySectionId}
            colorOf={tiers.colorOf}
            accent={tint}
          />
        </div>
      </div>

      <SelectionBar
        picks={picks}
        sections={sections}
        standing={
          zone
            ? {
                id: zone.id,
                name: zone.name,
                qty: standing.qty,
                max: Math.min(limitFor(zone.ticketId), zone.left),
                onQty: fixedQty ? null : (qty) => pickStanding(zone, qty),
              }
            : null
        }
        total={total}
        legend={leveled ? null : tiers.legend}
        hasRestricted={hasRestricted}
        formatPrice={currency}
        onTicket={chooseTicket}
        onClear={clearSelection}
        onConfirm={confirm}
        confirmLabel={confirmLabel}
        problem={loneSeat}
        busy={busy}
        accent={tint}
        secondsLeft={secondsLeft}
        holdSeconds={holdMinutes * 60}
        coverUrl={event?.coverUrl}
      />
    </div>
  );
}

export default SeatPicker;
