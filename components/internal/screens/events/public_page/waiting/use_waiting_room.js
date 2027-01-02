"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { toast } from "sonner";

import { keepLineToken, lineToken, setLineToken, storedLineToken } from "@/lib/events/line_token";
import { nextAsk, onMyClock, waitingRoom } from "@/lib/events/waiting_room";
import { postJson } from "@/lib/messaging/post_json";

const RETRY_MS = 8000;

// Keeps this browser's place in the event's waiting room. `run` starts what the buyer clicked once it's their turn; without a waiting room, at once.
// `start` is what opens when a turn comes after a reload, when what they clicked is no longer known.
export function useWaitingRoom({ event, live, start }) {
  const eventId = event?.id;
  const room = waitingRoom(event);
  const on = Boolean(live && eventId && room.on);
  const [answer, setAnswer] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // Counts every answer, a failed one too, so the next question is always planned.
  const [asked, setAsked] = useState(0);
  const wanted = useRef(null);

  const ask = useCallback(async (join = false) => {
    const data = await postJson(`/api/e/${eventId}/line`, { token: storedLineToken(eventId) || lineToken(), join });
    setAsked((n) => n + 1);
    if (data.error) {
      setProblem(data.error);
      return null;
    }
    setProblem("");
    if (data.token) keepLineToken(eventId, data.token);
    else if (["new", "over", "off"].includes(data.state)) keepLineToken(eventId, "");
    const mine = (at) => (at ? onMyClock(at, data) : null);
    const next = { ...data, opensOn: mine(data.opensAt), startsOn: mine(data.startsAt), endsOn: mine(data.endsAt) };
    setAnswer(next);
    return next;
  }, [eventId]);

  const go = () => {
    const action = wanted.current || start;
    wanted.current = null;
    setOpen(false);
    action?.();
  };

  const run = async (action) => {
    if (!on || (answer?.state === "in" && answer.endsOn > Date.now())) return action();
    setBusy(true);
    const next = await ask(true);
    setBusy(false);
    if (!next) {
      toast.error("We couldn't check your place in line. Please try again.");
      return undefined;
    }
    if (["in", "off"].includes(next.state)) return action();
    wanted.current = action;
    setOpen(true);
    return undefined;
  };

  const state = answer?.state;
  const arrived = useEffectEvent((next) => {
    if (next?.state === "in" && state !== "in") {
      if (document.hidden) {
        const title = document.title;
        document.title = `It's your turn: ${event.name}`;
        document.addEventListener("visibilitychange", () => { document.title = title; }, { once: true });
      }
      // Somebody who closed the window is asked first, so checkout never opens over what they're reading.
      if (open) go();
      else setOpen(true);
    }
    if (next?.state === "over" && next.outcome === "timeout") setOpen(true);
  });

  // A reload or a second tab picks the place up again.
  useEffect(() => {
    if (!on) return undefined;
    const token = storedLineToken(eventId);
    if (!token) return undefined;
    let alive = true;
    setLineToken(token);
    Promise.resolve().then(() => ask()).then((next) => {
      if (alive && ["before", "waiting"].includes(next?.state)) setOpen(true);
    });
    return () => {
      alive = false;
    };
  }, [on, eventId, ask]);

  const following = on && (["before", "waiting", "in"].includes(state) || (state === "early" && open));
  const wait = useEffectEvent(() => (problem ? RETRY_MS : nextAsk(answer, { jitter: Math.random() })));
  useEffect(() => {
    if (!following) return undefined;
    let alive = true;
    const again = () => ask(state === "early").then((next) => alive && arrived(next));
    const timer = setTimeout(again, wait());
    // A tab in the background asks less often, so it catches up as soon as it's looked at.
    const onShow = () => document.visibilityState === "visible" && again();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [following, asked, state, ask]);

  const forget = () => {
    keepLineToken(eventId, "");
    setAnswer(null);
  };
  return {
    on,
    room,
    answer,
    open,
    busy,
    problem,
    run,
    go,
    close: () => setOpen(false),
    rejoin: () => run(wanted.current || start),
    leave: () => {
      postJson(`/api/e/${eventId}/line`, { token: storedLineToken(eventId) || lineToken(), leave: true });
      forget();
      setOpen(false);
    },
    finish: forget,
    // Whether checkout may be open right now.
    clear: !on || state === "in" || state === "off",
    turn: on && state === "in" ? { endsOn: answer.endsOn } : null,
    ranOut: () => {
      keepLineToken(eventId, "");
      setAnswer({ state: "over", outcome: "timeout" });
      setOpen(true);
    },
  };
}
