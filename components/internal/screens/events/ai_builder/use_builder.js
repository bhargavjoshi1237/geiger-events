"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { builderApi } from "@/lib/ai_builder/api";
import { clearStart, readStart, returnToDraft } from "@/lib/ai_builder/handoff";
import { createRunner } from "@/lib/ai_builder/runner";

// One conversation per open builder. The hooks can change between renders, so the runner is handed the latest ones.
export function useBuilder(eventId, hooks) {
  const [runner] = useState(() => createRunner({ api: builderApi, eventId }));

  useEffect(() => runner.use(hooks));

  useEffect(() => {
    runner.open({ resume: !readStart(eventId) });
    return () => returnToDraft(eventId, runner.close());
  }, [eventId, runner]);

  const state = useSyncExternalStore(runner.subscribe, runner.getState, runner.getState);
  // Whatever was written in Create Event goes as soon as a conversation is open, also when opening took a second try.
  useEffect(() => {
    const start = state.phase === "ready" ? readStart(eventId) : null;
    if (start && runner.send(start)) clearStart(eventId);
  }, [eventId, runner, state.phase]);

  return { state, runner };
}
