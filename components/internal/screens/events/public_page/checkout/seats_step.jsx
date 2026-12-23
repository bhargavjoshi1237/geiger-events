"use client";

import { useMemo } from "react";

import { SeatPicker } from "../../seat_picker";

export function SeatsStep({ event, checkout, accent }) {
  const {
    seating,
    seatMode,
    lockedTicketIds,
    byPrice,
    ticket,
    qty,
    setQty,
    seatSel,
    setSeatSel,
    busy,
    setStep,
    confirmSeats,
  } = checkout;

  const locked = lockedTicketIds.join("|");
  const openSeating = useMemo(() => {
    if (!locked) return seating;
    const closed = new Set(locked.split("|"));
    const sectionTiers = Object.fromEntries(
      Object.entries(seating?.sectionTiers || {}).filter(([, ticketId]) => !closed.has(String(ticketId))),
    );
    return { ...seating, sectionTiers };
  }, [seating, locked]);

  return (
    <SeatPicker
      event={event}
      seating={openSeating}
      mode={seatMode}
      initialParty={qty}
      initialSort={byPrice ? "price" : "best"}
      tickets={event?.tickets || []}
      ticketId={seatMode === "type-first" ? ticket?.id ?? null : null}
      requiredQty={seatMode === "type-first" ? qty : 0}
      accent={accent}
      onConfirm={confirmSeats}
      confirmLabel={seatMode === "type-first" ? "Confirm seats" : "Reserve seats"}
      onBack={seatMode === "type-first" ? () => !busy && setStep("details") : undefined}
      initialSelection={seatSel}
      onChange={(sel) => {
        setSeatSel(sel);
        const places = sel.standing?.qty || sel.seatIds.length;
        if (seatMode === "map-first" && places) setQty(places);
      }}
    />
  );
}
