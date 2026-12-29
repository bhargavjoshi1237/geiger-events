"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { builderApi } from "@/lib/ai_builder/api";
import { clearStart, readStart } from "@/lib/ai_builder/handoff";
import { createRunner } from "@/lib/ai_builder/runner";

// One conversation per open builder. The hooks can change between renders, so the runner is handed the latest ones.
export function useBuilder(eventId, hooks) {
  const [runner] = useState(() => createRunner({ api: builderApi, eventId }));

  useEffect(() => runner.use(hooks));

  useEffect(() => {
    let alive = true;
    const start = readStart(eventId);
    runner.open({ resume: !start }).then(() => {
      if (alive && start && runner.send(start)) clearStart(eventId);
    });
    return () => {
      alive = false;
      runner.close();
    };
  }, [eventId, runner]);

  const state = useSyncExternalStore(runner.subscribe, runner.getState, runner.getState);
  return { state, runner };
}
