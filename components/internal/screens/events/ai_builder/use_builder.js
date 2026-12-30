"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { builderApi } from "@/lib/ai_builder/api";
import { createChats } from "@/lib/ai_builder/chats";
import { clearStart, readStart, returnToDraft } from "@/lib/ai_builder/handoff";
import { OPENING } from "@/lib/ai_builder/runner";

const nothing = () => () => {};
const opening = () => OPENING;

// The chats of one event for as long as the builder is open. The hooks can change between renders, so the chats are handed the latest ones.
export function useBuilder(eventId, hooks) {
  const [chats] = useState(() => createChats({ api: builderApi, eventId }));

  useEffect(() => chats.use({ ...hooks, onUnsent: (items) => returnToDraft(eventId, items) }));

  useEffect(() => {
    chats.begin({ resume: !readStart(eventId) });
    return () => returnToDraft(eventId, chats.close());
  }, [eventId, chats]);

  const list = useSyncExternalStore(chats.subscribe, chats.getState, chats.getState);
  const { runner } = list;
  const state = useSyncExternalStore(runner?.subscribe ?? nothing, runner?.getState ?? opening, runner?.getState ?? opening);
  // Whatever was written in Create Event goes as soon as a chat is open, also when opening took a second try.
  useEffect(() => {
    const start = state.phase === "ready" ? readStart(eventId) : null;
    if (start && runner?.send(start)) clearStart(eventId);
  }, [eventId, runner, state.phase]);

  return { chats, list, runner, state };
}
