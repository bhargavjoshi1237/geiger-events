"use client";

import { useMemo } from "react";

import { ticketAvailable } from "@/lib/events/reserved";
import { buildSeatTiers, seatSales, sectionOpenings } from "@/lib/seating/price_tiers";
import { isOnSale } from "@/lib/seating/seat_rules";
import { isStanding, publicPlacesLeft, standingZones } from "@/lib/seating/zones";

const NONE = [];

// What the buyer's map has on sale, seat by seat and section by section. `onlyTicketId` is the ticket already chosen in ticket-first mode.
export function useSeatSales({ event, seating, data, taken, tickets, onlyTicketId = null }) {
  const sectionTiers = useMemo(() => seating?.sectionTiers || {}, [seating?.sectionTiers]);
  const sections = data?.sections ?? NONE;
  const paint = data?.paint ?? NONE;

  // A standing zone can still carry the chairs it had when it was seated; buyers never see those.
  const seats = useMemo(() => {
    const zoneIds = new Set(sections.filter(isStanding).map((s) => s.id));
    return (data?.seats ?? NONE).filter((seat) => !zoneIds.has(seat.sectionId));
  }, [data, sections]);

  const seatsById = useMemo(() => new Map(seats.map((seat) => [seat.id, seat])), [seats]);

  const offered = useMemo(
    () => (onlyTicketId == null ? tickets : tickets.filter((t) => String(t.id) === String(onlyTicketId))),
    [tickets, onlyTicketId],
  );
  const saleOf = useMemo(() => seatSales({ seating, paint, tickets: offered }), [seating, paint, offered]);
  const anySaleOf = useMemo(() => seatSales({ seating, paint, tickets }), [seating, paint, tickets]);

  // A section with chairs is open while one of them sells; one without is told by the ticket it's mapped to.
  const closedSectionIds = useMemo(() => {
    const chairs = new Set();
    const selling = new Set();
    for (const seat of seats) {
      chairs.add(seat.sectionId);
      if (!selling.has(seat.sectionId) && saleOf(seat)) selling.add(seat.sectionId);
    }
    const offeredIds = new Set(offered.map((t) => String(t.id)));
    return new Set(
      sections
        .filter((s) => (chairs.has(s.id) ? !selling.has(s.id) : !offeredIds.has(String(sectionTiers[s.id]))))
        .map((s) => s.id),
    );
  }, [sections, seats, saleOf, offered, sectionTiers]);

  const tiers = useMemo(
    () => buildSeatTiers({ sections, seats, seating, saleOf, tickets }),
    [sections, seats, seating, saleOf, tickets],
  );

  // A section that's closed to this buyer still says what it holds.
  const openings = useMemo(() => {
    const closed = (seat) => closedSectionIds.has(seat.sectionId);
    return sectionOpenings(seats, {
      saleOf: (seat) => (closed(seat) ? anySaleOf(seat) : saleOf(seat)),
      isOpen: (seat) => isOnSale(seat) && !taken.has(seat.id) && (closed(seat) || Boolean(saleOf(seat))),
    });
  }, [seats, taken, closedSectionIds, saleOf, anySaleOf]);

  const zones = useMemo(
    () =>
      standingZones({
        sections,
        sectionTiers,
        tickets,
        leftOf: (id, places) =>
          Math.min(
            publicPlacesLeft({ places, ticketId: id, ticketSold: event?.ticketSold, seats: data?.seats, taken }),
            ticketAvailable(event, tickets.find((t) => t.id === id), event?.ticketSold || {}),
          ),
      }).filter((zone) => !closedSectionIds.has(zone.id)),
    [data, sections, sectionTiers, tickets, event, taken, closedSectionIds],
  );

  return { sections, seats, seatsById, sectionTiers, offered, saleOf, closedSectionIds, tiers, openings, zones };
}
