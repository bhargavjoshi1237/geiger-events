"use client";

import { useEffect, useState } from "react";

import { getStaffEvent } from "@/lib/supabase/events";

// Loads the event for the staff code that opened this page and hands it to `children`; null until it arrives or while offline.
export function StaffEvent({ eventId, code, children }) {
  const [event, setEvent] = useState(null);

  useEffect(() => {
    let alive = true;
    getStaffEvent(eventId, code).then((row) => alive && setEvent(row));
    return () => {
      alive = false;
    };
  }, [eventId, code]);

  return children(event);
}

export default StaffEvent;
