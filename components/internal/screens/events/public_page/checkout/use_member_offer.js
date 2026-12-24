"use client";

import { useEffect, useState } from "react";

// What a signed-in portal member gets at this event, or null. The server decides; checkout works it out again before charging.
export function useMemberOffer(eventId, active) {
  const [member, setMember] = useState(null);
  useEffect(() => {
    if (!active || !eventId) return undefined;
    let alive = true;
    fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/checkout/member?eventId=${encodeURIComponent(eventId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (alive) setMember(data?.member || null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [eventId, active]);
  return member;
}
