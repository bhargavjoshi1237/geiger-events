"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { listVersions } from "@/lib/supabase/event_versions";
import { getEvent } from "@/lib/supabase/events";
import { listMembers } from "@/lib/supabase/team";
import { getUser } from "@/lib/supabase/user";

// The next moment a schedule starts or ends, plus the minute the database takes to act on it.
function nextTurn(schedules) {
  const times = schedules.filter(({ state }) => state === "waiting" || state === "live").map((s) => new Date(s.state === "waiting" ? s.startsAt : s.endsAt).getTime());
  return times.length ? Math.max(Math.min(...times) + 65_000 - Date.now(), 30_000) : null;
}
const A_DAY = 86_400_000;

// Lets an open list know that a version was added somewhere else on the page.
const lists = new Set();
export const versionsChanged = () => lists.forEach((reload) => reload());

// An event's versions and schedules: null while loading, { failed }, { absent } where versions aren't set up, or { mark, versions, schedules }.
// `onMoved` gets the saved event when a schedule changed it while this was open.
export function useVersions(event, unsaved, onMoved) {
  const [data, setData] = useState(null);
  const [tick, setTick] = useState(0);
  const latest = useRef({});
  useEffect(() => {
    latest.current = { ...latest.current, unsaved, onMoved };
  });
  const reload = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    lists.add(reload);
    return () => {
      lists.delete(reload);
    };
  }, [reload]);

  useEffect(() => {
    let alive = true;
    listVersions(event.id).then(async (found) => {
      if (!alive) return;
      const { mark, watching } = latest.current;
      latest.current = { ...latest.current, mark: found?.mark, watching: false };
      setData((now) => found || (now?.versions ? now : { failed: true }));
      if (!watching || !found?.mark || found.mark === mark) return;
      const saved = await getEvent(event.id);
      if (alive && saved && !latest.current.unsaved) latest.current.onMoved?.(saved);
    });
    return () => {
      alive = false;
    };
  }, [event, unsaved, tick]);

  useEffect(() => {
    const look = () => {
      if (document.visibilityState !== "visible") return;
      latest.current.watching = true;
      reload();
    };
    document.addEventListener("visibilitychange", look);
    const wait = data?.schedules ? nextTurn(data.schedules) : null;
    const timer = wait !== null && wait < A_DAY ? setTimeout(look, wait) : null;
    return () => {
      document.removeEventListener("visibilitychange", look);
      clearTimeout(timer);
    };
  }, [data, reload]);

  const retry = useCallback(() => {
    setData(null);
    reload();
  }, [reload]);
  return { data, reload, retry };
}

// Who made each version, by user id.
export function useNames(projectId) {
  const [names, setNames] = useState({});
  useEffect(() => {
    let alive = true;
    Promise.all([listMembers(projectId), getUser()]).then(([members, me]) => {
      if (!alive) return;
      const found = Object.fromEntries((members || []).filter((member) => member.userId).map((member) => [member.userId, member.name || member.email]));
      setNames(me ? { ...found, [me.id]: "You" } : found);
    });
    return () => {
      alive = false;
    };
  }, [projectId]);
  return names;
}
