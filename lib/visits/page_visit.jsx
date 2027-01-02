"use client";

import { useEffect } from "react";

import { startVisit } from "./client";

// Drop this on a public event page to count the visit. Never used in the editor's preview or the demo.
export function PageVisit({ eventId }) {
  useEffect(() => {
    // Give a page that is being closed at once, or loaded ahead, the chance not to count.
    const timer = setTimeout(() => {
      if (document.visibilityState === "visible") startVisit(eventId);
      else document.addEventListener("visibilitychange", () => startVisit(eventId), { once: true });
    }, 800);
    return () => clearTimeout(timer);
  }, [eventId]);
  return null;
}
