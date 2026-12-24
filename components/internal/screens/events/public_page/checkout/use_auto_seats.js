"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { linesFromSeats } from "@/lib/orders/lines";
import { pickBestBlock } from "@/lib/seating/auto_pick";
import { inAnyLevel, seatPricing } from "@/lib/seating/levels";
import { buildRowQuality } from "@/lib/seating/quality";
import { isStanding, publicPlacesLeft, ticketPlaces } from "@/lib/seating/zones";
import { getEventSeating, holdSeats, releaseSeats, seatToken } from "@/lib/supabase/seating";

// Whether any chair is sold under this ticket, by its section or its price level.
function sellsChairs({ sections, seats, paint }, seating, ticket) {
  const zoneIds = new Set(sections.filter(isStanding).map((s) => s.id));
  const { ticketIdsOf } = seatPricing({ seating, paint, tickets: [ticket] });
  return seats.some((seat) => !zoneIds.has(seat.sectionId) && ticketIdsOf(seat).length > 0);
}

const REPICK_MS = 350;
const TRIES = 4;

// "Selection by price": holds the best seats together for the ticket and quantity, and picks again when either changes or the hold ends.
// `onGiveUp(reason)` runs when the buyer has to choose on the map instead.
export function useAutoSeats({ active, event, ticket, qty, seatSel, setSeatSel, onGiveUp }) {
  // A ticket that opens no chairs: { ticketId, zones, left }, zones being empty when it isn't on the map at all.
  const [noChairs, setNoChairs] = useState(null);
  const [failed, setFailed] = useState(false);
  const planRef = useRef(null);
  const queueRef = useRef(Promise.resolve());
  // Read at run time: a re-render of the page mustn't restart a pick that's under way.
  const latest = useRef({ event, ticket, onGiveUp });
  useEffect(() => {
    latest.current = { event, ticket, onGiveUp };
  });

  const eventId = event?.id;
  const ticketId = ticket?.id != null ? String(ticket.id) : null;
  const standing = noChairs && noChairs.ticketId === ticketId ? noChairs : null;
  const held = Boolean(seatSel?.auto) && String(seatSel.ticketId) === ticketId && seatSel.seatIds.length === qty;
  const pending = active && !held && !standing && !failed;

  useEffect(() => {
    if (!pending || !eventId) return undefined;
    let current = true;

    const load = async () => {
      const data = await getEventSeating(eventId, { ownHoldsOpen: true });
      planRef.current = data ? { ...data, eventId, quality: buildRowQuality(data) } : null;
      return planRef.current;
    };

    const pick = async () => {
      const { event: now, ticket: wanted } = latest.current;
      const sectionTiers = now.seating?.sectionTiers || {};
      let plan = planRef.current?.eventId === eventId ? planRef.current : await load();
      if (!current) return;
      if (!plan) {
        setFailed(true);
        return;
      }
      const places = ticketPlaces(plan.sections, sectionTiers, ticketId);
      // A ticket whose chairs are all painted over has none left, but it's still a seated ticket unless it opens a standing zone.
      const seated = places.seated.length > 0 || inAnyLevel(now.seating, ticketId);
      if (!seated || (places.standing.length && !sellsChairs(plan, now.seating, wanted))) {
        const left = publicPlacesLeft({ places, ticketId, ticketSold: now.ticketSold, seats: plan.seats, taken: plan.taken });
        setNoChairs({ ticketId, zones: places.standing.map((s) => s.name), left });
        return;
      }

      const token = seatToken();
      // From here the server's holds change, so the last seats shown can't be relied on.
      setSeatSel(null);
      for (let attempt = 0; attempt < TRIES && plan; attempt += 1) {
        const { offer, reason } = pickBestBlock({
          ...plan,
          sectionTiers,
          levels: now.seating?.levels,
          ticket: wanted,
          quantity: qty,
          noSingles: Boolean(now.seating?.noSingles),
        });
        if (!offer) {
          await releaseSeats(eventId, token);
          if (current) latest.current.onGiveUp(reason);
          return;
        }
        const result = await holdSeats(eventId, offer.seatIds, token, Number(now.seating?.holdMinutes) || 10);
        if (!current) {
          await releaseSeats(eventId, token);
          return;
        }
        if (!result) break;
        if (result.ok) {
          const seatsById = new Map(plan.seats.map((seat) => [seat.id, seat]));
          const seatTickets = Object.fromEntries(result.held.map((id) => [id, ticketId]));
          setSeatSel({
            auto: true,
            seats: result.held.map((id) => seatsById.get(id)).filter(Boolean),
            seatIds: result.held,
            seatTickets,
            lines: linesFromSeats(result.held, seatTickets, [wanted]),
            ticketId: wanted.id,
            price: Number(wanted.price) || 0,
            token,
            expiresAt: result.expiresAt,
            sections: plan.sections,
          });
          return;
        }
        // Someone else got one of them first: look at what's open now and try the next best.
        plan = await load();
        if (!current) {
          await releaseSeats(eventId, token);
          return;
        }
      }
      await releaseSeats(eventId, token);
      planRef.current = null;
      if (current) setFailed(true);
    };

    // One at a time, so an earlier quantity's hold can't land on top of the latest one.
    const timer = setTimeout(
      () => {
        queueRef.current = queueRef.current.then(() => (current ? pick() : undefined));
      },
      planRef.current ? REPICK_MS : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [pending, eventId, ticketId, qty, setSeatSel]);

  // The hold ran out while the buyer was still filling in the form.
  const expiresAt = active && held ? seatSel.expiresAt : null;
  useEffect(() => {
    if (!expiresAt) return undefined;
    const timer = setTimeout(
      () => {
        planRef.current = null;
        setSeatSel(null);
        toast.message("Your seat hold ran out. We're picking your seats again.");
      },
      Math.max(0, new Date(expiresAt).getTime() - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expiresAt, setSeatSel]);

  // Reopening the checkout starts from what's open now.
  const reset = () => {
    setNoChairs(null);
    setFailed(false);
  };
  useEffect(() => {
    if (!active) planRef.current = null;
  }, [active]);

  return { active, pending, failed: active && failed, standing: active ? standing : null, reset };
}
