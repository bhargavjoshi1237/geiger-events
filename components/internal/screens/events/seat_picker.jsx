"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { LogoLoading } from "@geiger/ui";
import { linesFromSeats } from "@/lib/orders/lines";
import { inAnyLevel } from "@/lib/seating/levels";
import { venuePicture } from "@/lib/seating/outline";
import { openColors, ticketForSeat } from "@/lib/seating/price_tiers";
import {
  ACCESSIBLE_KINDS,
  buildSeatOffers,
  filterOffers,
  offerPriceRange,
  sortOffers,
  suggestOffer,
} from "@/lib/seating/offers";
import { buildRowQuality } from "@/lib/seating/quality";
import { sectionTitle } from "@/lib/seating/seat_labels";
import { focusChoices } from "@/lib/seating/seat_view";
import { MAX_HELD_SEATS, chairNote, isOnSale, isRestricted } from "@/lib/seating/seat_rules";
import { strandedMessage, strandedSeats } from "@/lib/seating/singles";
import { isStanding, ticketOnMap } from "@/lib/seating/zones";
import { maxOrderQty, orderLimitMessage } from "@/lib/events/group";
import { eventMoney } from "@/lib/events/money";
import {
  getEventSeating,
  holdSeats,
  releaseSeats,
  seatToken,
} from "@/lib/supabase/seating";

import { VenueChart } from "@/components/internal/shared/venue_chart";
import { measureSeatPitch } from "@/lib/seating/viewport";

import { SeatFilters } from "./seat_filters";
import { SeatLegend, priceText } from "./seat_legend";
import { SeatOffers } from "./seat_offers";
import { SeatOrder } from "./seat_order";
import { SeatView, useCanViewSeats } from "./seat_view";
import { offerNote } from "./seat_words";
import { cn } from "@/lib/utils";
import { useSeatSales } from "./use_seat_sales";

const CLICKABLE = new Set(["available", "selected", "accessible", "restricted"]);
const isClickable = (state) => CLICKABLE.has(state);

// A restricted chair's own note says "Restricted view", so that state has no words here.
const STATE_WORDS = {
  accessible: "Accessible space",
  filtered: "Hidden by your filters",
  selected: "Your seat",
  sold: "Sold",
  unavailable: "Not on sale",
};

// Where the map is read and seats are held; a season ticket holds them at every event at once.
const ONE_EVENT = { load: getEventSeating, hold: holdSeats, release: releaseSeats };

const accentColor = (accent) =>
  (typeof accent === "string" ? accent : accent?.color) || null;

// What a seat sells as: its price level, or its only ticket.
const offerName = (sale) => sale?.level?.name || (sale?.tickets.length === 1 ? sale.tickets[0].name : "") || "";

// Ways to sell a seat that the buyer can tell apart: a price level, or a ticket.
const kindOf = (level, ticketId) => (level ? `level:${level.id}` : `ticket:${ticketId}`);
const kindOfSale = (sale) => kindOf(sale.level, sale.tickets[0].id);

const VIEW_OUT_MS = 300;
const NONE_HIDDEN = new Set();
const NOTHING_TAKEN = new Set();
const rowOf = (seat) => `${seat.sectionId}::${seat.rowLabel}`;
// Whether choosing this offer takes its seats, or only shows its row for the buyer to pick from.
const picksSeats = (offer) => offer.fits && !offer.strands && offer.seatIds.length > 0;

export function SeatPicker({
  event,
  seating,
  mode: modeOverride = null,
  tickets = [],
  // Type-first: the ticket the buyer came with. A seat elsewhere moves them to its ticket, unless this one is locked.
  ticketId = null,
  ticketLocked = false,
  requiredQty = 0,
  seatsOnly = false,
  initialParty = 1,
  initialSort = "best",
  onChange,
  accent,
  onConfirm,
  confirmLabel = "Reserve Seats",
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
  const [hiddenKinds, setHiddenKinds] = useState(NONE_HIDDEN);
  const [selectedOfferId, setSelectedOfferId] = useState(null);
  const [party, setParty] = useState(() => Math.max(1, initialParty));
  // The standing zone chosen instead of seats: { id, qty }.
  const [standing, setStanding] = useState(() => initialSelection?.standing ?? null);
  const chartRef = useRef(null);
  // The chosen seat whose view is open over the map.
  const [viewingId, setViewingId] = useState(null);
  // The view shrinks back into the map before it goes; VIEW_OUT_MS matches .seat-view-out in motion.css.
  const [viewLeaving, setViewLeaving] = useState(false);
  const leaveTimer = useRef(0);
  useEffect(() => () => clearTimeout(leaveTimer.current), []);
  const openView = (seat) => {
    clearTimeout(leaveTimer.current);
    setViewLeaving(false);
    chartRef.current?.focusSeats([seat]);
    setViewingId(seat.id);
  };
  const closeView = useCallback(() => {
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    clearTimeout(leaveTimer.current);
    setViewLeaving(true);
    leaveTimer.current = setTimeout(() => {
      setViewingId(null);
      setViewLeaving(false);
    }, still ? 0 : VIEW_OUT_MS);
  }, []);
  const canView = useCanViewSeats();

  const mode = modeOverride || seating?.mode || "map-first";
  const holdMinutes = Number(seating?.holdMinutes) || 10;
  const [token] = useState(() => initialSelection?.token || seatToken());
  const tint = accentColor(accent);
  const eventCurrency = event?.payments?.currency;
  const money = useMemo(() => eventMoney({ payments: { currency: eventCurrency } }), [eventCurrency]);
  // Type-first buyers chose their quantity a step earlier.
  const fixedQty = requiredQty > 0;
  const startTicketId = mode === "type-first" && ticketId ? String(ticketId) : null;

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
  const sellable = useMemo(() => {
    if (!seatsOnly || !data?.sections) return seating;
    const zoneIds = new Set(data.sections.filter(isStanding).map((section) => section.id));
    return { ...seating, sectionTiers: Object.fromEntries(Object.entries(seating?.sectionTiers || {}).filter(([id]) => !zoneIds.has(id))) };
  }, [seatsOnly, data, seating]);

  const { sections, seats, seatsById, sectionTiers, offered, saleOf, closedSectionIds, tiers, openings, zones } = useSeatSales({
    event,
    seating: sellable,
    data,
    taken,
    tickets,
    onlyTicketId: ticketLocked ? startTicketId : null,
  });

  const ticketOfSeat = (seat, chosen = seatTickets) => ticketForSeat(saleOf(seat), chosen[seat.id] ?? startTicketId);

  // An order takes the smallest limit among its tickets.
  const limitOf = (ids, chosen) => {
    const picked = ids.map((id) => seatsById.get(id)).filter(Boolean);
    const ticketIds = new Set(picked.map((seat) => ticketOfSeat(seat, chosen)?.id));
    return Math.min(...[...ticketIds].map(limitFor));
  };

  const sectionMeta = useCallback((section) => {
    const mapped = Number(ticketById.get(String(sectionTiers[section.id]))?.price) || 0;
    if (isStanding(section)) {
      const left = zones.find((zone) => zone.id === section.id)?.left ?? 0;
      return { available: left, unit: "standing place", price: mapped ? money(mapped) : null };
    }
    const own = openings.get(section.id);
    const price = own ? own.low : mapped;
    return { available: own?.open ?? 0, price: price || own?.several ? priceText(money, price, own?.several) : null };
  }, [ticketById, sectionTiers, zones, openings, money]);

  // Whether a seat on sale is one the buyer asked to see.
  const wanted = useCallback(
    (seat, sale) =>
      (!accessibleOnly || ACCESSIBLE_KINDS.has(seat.kind)) && (maxPrice === null || sale.low <= maxPrice) && !hiddenKinds.has(kindOfSale(sale)),
    [accessibleOnly, maxPrice, hiddenKinds],
  );

  // The map is only redrawn when one of these two changes.
  const chosenIds = useMemo(() => new Set(selected), [selected]);
  const seatState = useCallback((seat) => {
    if (chosenIds.has(seat.id)) return "selected";
    const sale = isOnSale(seat) ? saleOf(seat) : null;
    if (!sale) return "unavailable";
    if (taken.has(seat.id)) return "sold";
    if (!wanted(seat, sale)) return "filtered";
    if (ACCESSIBLE_KINDS.has(seat.kind)) return "accessible";
    return isRestricted(seat) ? "restricted" : "available";
  }, [chosenIds, saleOf, taken, wanted]);

  const seatColorOf = useCallback((seat) => tiers.colorOf?.(seat) ?? tiers.colorBySectionId[seat.sectionId]?.hex, [tiers]);

  const sectionNames = useMemo(() => new Map(sections.map((s) => [s.id, s.name])), [sections]);

  const seatLabel = (seat, state) => {
    // A price is only worth reading on a seat the buyer can have.
    const sale = isClickable(state) ? saleOf(seat) : null;
    const chosen = state === "selected" ? ticketOfSeat(seat) : null;
    const price = chosen ? Number(chosen.price) || 0 : sale?.low;
    const several = !chosen && sale?.several;
    return {
      place: [
        ["Section", sectionNames.get(seat.sectionId) || "–"],
        ["Row", seat.rowLabel || "–"],
        ["Seat", seat.seatLabel || "–"],
      ],
      name: chosen ? chosen.name : offerName(sale),
      price: price || several ? priceText(money, price, several) : "",
      notes: [STATE_WORDS[state], chairNote(seat)].filter(Boolean),
      color: isClickable(state) ? seatColorOf(seat) : null,
    };
  };

  const sectionLabel = (section) => {
    const { available, price } = sectionMeta(section);
    const what = isStanding(section) ? "place" : "seat";
    const title = isStanding(section) ? section.name : sectionTitle(section.name);
    if (closedSectionIds.has(section.id)) return { title, detail: ticketLocked && startTicketId ? "Sold with another ticket" : "Not on sale" };
    return {
      title,
      detail: available ? [price, `${available} ${what}${available === 1 ? "" : "s"} left`].filter(Boolean).join(" · ") : "Sold out",
    };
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

  // What there is to choose between, dearest first: the organiser's price levels, or the tickets themselves.
  const kinds = useMemo(() => {
    const byKey = new Map();
    const add = (key, kind) => {
      const known = byKey.get(key);
      if (!known) byKey.set(key, { key, ...kind });
      else if (kind.price < known.price) known.price = kind.price;
    };
    for (const offer of allOffers) {
      add(kindOf(offer.level, offer.ticketId), { name: offer.level?.name || offer.ticketName, color: offer.level?.color, price: offer.price, several: offer.several });
    }
    for (const zone of zones) add(kindOf(null, zone.ticketId), { name: zone.ticketName, price: zone.price });
    return [...byKey.values()].sort((a, b) => b.price - a.price);
  }, [allOffers, zones]);

  const matching = useMemo(
    () => sortOffers(filterOffers(allOffers, { maxPrice }).filter((offer) => !hiddenKinds.has(kindOf(offer.level, offer.ticketId))), sort),
    [allOffers, maxPrice, hiddenKinds, sort],
  );
  // The ticket they came with is suggested first, then whatever else is on sale.
  const ofStart = (offer) => offer.ticketIds.includes(startTicketId);
  const buyable = matching.filter((o) => partySize <= limitFor(o.ticketId));
  const bestOffer = (startTicketId && suggestOffer(buyable.filter(ofStart))) || suggestOffer(buyable);
  // The best row can score below one that doesn't fit the party, so it's put first where the list is sorted by it.
  const visibleOffers =
    sort === "best"
      ? [...new Set([bestOffer, ...(startTicketId ? matching.filter(ofStart) : []), ...matching])].filter(Boolean)
      : matching;

  // Standing zones have no accessible spaces to show.
  const visibleZones = useMemo(
    () => (accessibleOnly ? [] : zones.filter((zone) => (maxPrice === null || zone.price <= maxPrice) && !hiddenKinds.has(kindOf(null, zone.ticketId)))),
    [accessibleOnly, zones, maxPrice, hiddenKinds],
  );

  // A colour on the map means there's something here to buy, so what's gone, or filtered out, has none.
  const onSale = useMemo(
    () =>
      openColors({
        seats,
        tiers,
        isOpen: (seat) => {
          const sale = isOnSale(seat) && !taken.has(seat.id) ? saleOf(seat) : null;
          return Boolean(sale) && wanted(seat, sale);
        },
        openZoneIds: visibleZones.filter((zone) => zone.left > 0).map((zone) => zone.id),
      }),
    [seats, tiers, taken, saleOf, wanted, visibleZones],
  );

  const picture = useMemo(
    () => venuePicture({ sections, field: data?.field, decor: data?.decor, aspect: data?.aspect }),
    [sections, data],
  );

  const clearFilters = () => {
    setMaxPrice(null);
    setHiddenKinds(NONE_HIDDEN);
    setAccessibleOnly(false);
  };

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

  // A seat that's let go while it's being looked from hands over to another chosen one, or closes the view.
  const viewing = viewingId ? (picks.find((pick) => pick.seat.id === viewingId) ?? picks[0])?.seat : null;
  if (viewingId && !viewing && !busy) setViewingId(null);
  const hasView = canView && Boolean(seating?.seatView?.on) && focusChoices(data ?? {}).length > 0;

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
  const startTicket = startTicketId ? ticketById.get(startTicketId) : null;
  const moved = Boolean(startTicket) && (zone ? [zone.ticketId] : picks.map((pick) => pick.ticket?.id)).some((id) => id && String(id) !== startTicketId);
  const isOpen = (seat) => isOnSale(seat) && !taken.has(seat.id) && Boolean(saleOf(seat));
  const shapes = {
    restricted: seats.some((seat) => isRestricted(seat) && isOpen(seat)),
    accessible: seats.some((seat) => ACCESSIBLE_KINDS.has(seat.kind) && isOpen(seat)),
  };

  // On a phone the map, the list and the order stack; side by side, the order sits under the list.
  return (
    <div className="relative grid h-full min-h-0 grid-rows-[minmax(13rem,45%)_minmax(0,1fr)_auto] overflow-hidden rounded-xl border border-border lg:grid-cols-[minmax(0,1fr)_clamp(23rem,34%,28rem)] lg:grid-rows-[minmax(0,1fr)_auto]">
      <div className="relative min-h-0 lg:row-span-2" inert={Boolean(viewing)}>
        <VenueChart
          ref={chartRef}
          storefront
          className="h-full"
          sections={sections}
          seats={seats}
          field={data.field}
          decor={data.decor}
          places={data.places}
          aspect={data.aspect}
          seatPitch={seatPitch}
          seatState={seatState}
          seatColorOf={seatColorOf}
          seatInteractive={isClickable}
          onSeatClick={toggleSeat}
          onSectionClick={onSectionClick}
          sectionMeta={sectionMeta}
          disabledSectionIds={closedSectionIds}
          seatLabel={seatLabel}
          sectionLabel={sectionLabel}
          colorBySectionId={onSale.colorBySectionId}
        />
        <SeatFilters
          onBack={onBack}
          busy={busy}
          quantity={partySize}
          onQuantityChange={mode === "map-first" && !fixedQty ? setParty : undefined}
          maxQuantity={Math.min(topLimit, Math.max(10, party))}
          range={range}
          maxPrice={maxPrice}
          onMaxPriceChange={setMaxPrice}
          kinds={kinds}
          hidden={hiddenKinds}
          onHiddenChange={setHiddenKinds}
          onView={hasView && picks.length ? () => openView(picks[0].seat) : undefined}
          formatPrice={money}
        />
        <SeatLegend bands={onSale.legend} kinds={shapes} formatPrice={money} className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[55%]" />
      </div>

      <div className="min-h-0 border-t border-border lg:border-l lg:border-t-0">
        <SeatOffers
          sections={sections}
          offers={visibleOffers}
          noteOf={(offer) => offerNote(pickedBy(offer))}
          zones={visibleZones}
          picture={picture}
          selectedZoneId={standing?.id ?? null}
          onSelectZone={(z) => pickStanding(z, party)}
          sort={sort}
          onSortChange={setSort}
          hasAccessible={shapes.accessible}
          accessibleOnly={accessibleOnly}
          onAccessibleChange={setAccessibleOnly}
          filtered={accessibleOnly || maxPrice !== null || hiddenKinds.size > 0}
          onClearFilters={clearFilters}
          party={partySize}
          bestOfferId={bestOffer?.id ?? null}
          selectedOfferId={selectedOfferId}
          onSelectOffer={chooseOffer}
          formatPrice={money}
          colorBySectionId={onSale.colorBySectionId}
          accent={tint}
        />
      </div>

      <SeatOrder
        className="lg:border-l"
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
        needed={fixedQty ? requiredQty : 0}
        total={total}
        formatPrice={money}
        onShow={(seat) => chartRef.current?.focusSeats([seat])}
        onRemove={toggleSeat}
        onTicket={chooseTicket}
        onClear={clearSelection}
        onConfirm={confirm}
        confirmLabel={confirmLabel}
        movedFrom={moved ? startTicket : null}
        problem={loneSeat}
        busy={busy}
        accent={tint}
        accentText={accent?.text}
        expiresAt={expiresAt}
        onExpire={onHoldExpire}
      />

      {hasView && viewing ? (
        <SeatView
          className={cn("absolute inset-0 z-30 col-start-1 col-end-2 row-start-1 row-end-3", viewLeaving ? "seat-view-out" : "seat-view-in")}
          venue={data}
          picture={picture}
          focus={seating.seatView.focus}
          seats={picks.map((pick) => pick.seat)}
          seat={viewing}
          onSeat={(id) => {
            // The map keeps up underneath, so closing lands on the seat last looked from.
            chartRef.current?.focusSeats([seatsById.get(id)].filter(Boolean));
            setViewingId(id);
          }}
          onClose={closeView}
        />
      ) : null}
    </div>
  );
}

export default SeatPicker;
