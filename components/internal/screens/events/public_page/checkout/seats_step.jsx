"use client";

import { useMemo } from "react";

import { SeatPicker } from "../../seat_picker";

export function SeatsStep({ event, checkout, accent }) {
  const {
    seating,
    seatMode,
    closedTicketIds,
    byPrice,
    startTicket,
    seatsMoveTicket,
    qty,
    setQty,
    seatSel,
    setSeatSel,
    busy,
    setStep,
    confirmSeats,
  } = checkout;

  // A seat is on sale while one of the tickets left here sells it.
  const closed = closedTicketIds.join("|");
  const tickets = useMemo(() => {
    const ids = new Set(closed.split("|"));
    return (event?.tickets || []).filter((t) => !ids.has(String(t.id)));
  }, [event?.tickets, closed]);

  return (
    <SeatPicker
      event={event}
      seating={seating}
      mode={seatMode}
      initialParty={qty}
      initialSort={byPrice ? "price" : "best"}
      tickets={tickets}
      ticketId={seatMode === "type-first" ? startTicket?.id ?? null : null}
      ticketLocked={!seatsMoveTicket}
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
