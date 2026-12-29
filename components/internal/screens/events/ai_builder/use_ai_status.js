"use client";

import { useEffect, useState } from "react";

import { builderApi } from "@/lib/ai_builder/api";
import { isPlaygroundActive } from "@/lib/playground/mode";

const FRESH_MS = 5 * 60 * 1000;
const known = new Map();

// Whether AI is set up for this project. Every entry point stays hidden until it says yes.
function readStatus(projectId) {
  const last = known.get(projectId);
  if (last && Date.now() - last.at < FRESH_MS) return last.promise;
  const promise = builderApi.status(projectId).catch(() => {
    known.delete(projectId);
    return { ready: false };
  });
  known.set(projectId, { at: Date.now(), promise });
  return promise;
}

export function useAiReady(projectId) {
  const [ready, setReady] = useState({ projectId: null, value: false });
  useEffect(() => {
    if (!projectId || isPlaygroundActive()) return undefined;
    let alive = true;
    readStatus(projectId).then((status) => alive && setReady({ projectId, value: status.ready === true }));
    return () => {
      alive = false;
    };
  }, [projectId]);
  return ready.projectId === projectId && ready.value;
}
