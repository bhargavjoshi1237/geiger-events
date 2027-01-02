"use client";

import { useEffect, useState } from "react";

const NONE = { member: null, can: null };

// { member, can }: what a signed-in portal member gets at this event, and what the organiser's payment account can do.
// The server decides; checkout works it out again before charging.
export function useCheckoutOffer(eventId, active) {
  const [offer, setOffer] = useState(NONE);
  useEffect(() => {
    if (!active || !eventId) return undefined;
    let alive = true;
    fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/checkout/member?eventId=${encodeURIComponent(eventId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (alive) setOffer(data || NONE);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [eventId, active]);
  return offer;
}

export const useMemberOffer = (eventId, active) => useCheckoutOffer(eventId, active).member || null;
