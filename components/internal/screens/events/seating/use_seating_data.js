"use client";

import { useCallback, useEffect, useState } from "react";

import { getEventSeating, listAssignments } from "@/lib/supabase/seating";

const NOTHING = { key: "", attempt: 0, live: null, assignments: null, failed: false };

// An event's map and who has each seat. A refresh keeps what's on screen until the new seats arrive, and a failed one keeps it and says so.
export function useSeatingData(eventId, mapId) {
  const key = eventId && mapId ? `${eventId}:${mapId}` : "";
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(NOTHING);

  useEffect(() => {
    if (!key) return undefined;
    let alive = true;
    Promise.all([getEventSeating(eventId), listAssignments(eventId)]).then(([map, list]) => {
      if (!alive) return;
      const live = map?.map?.id === mapId ? map : null;
      setResult((prev) => {
        const kept = prev.key === key ? prev : NOTHING;
        return { key, attempt, live: live ?? kept.live, assignments: list ?? kept.assignments, failed: !live || !list };
      });
    });
    return () => {
      alive = false;
    };
  }, [key, eventId, mapId, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const current = result.key === key ? result : NOTHING;
  const answered = Boolean(key) && result.key === key;
  return {
    live: current.live,
    assignments: current.assignments,
    failed: current.failed,
    loading: Boolean(key) && !answered,
    refreshing: answered && result.attempt !== attempt,
    reload,
  };
}
