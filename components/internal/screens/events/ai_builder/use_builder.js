"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { builderApi } from "@/lib/ai_builder/api";
import { createChats } from "@/lib/ai_builder/chats";
import { clearStart, readStart, returnToDraft } from "@/lib/ai_builder/handoff";
import { OPENING } from "@/lib/ai_builder/runner";
import { removeOwnEventImage, uploadEventImage } from "@/lib/supabase/storage";

const nothing = () => () => {};
const opening = () => OPENING;

const EFFORT = "events.ai-builder.thinking";

// The thinking level picked last on this device, for the next new chat. Storage can be blocked.
function usualEffort() {
  try {
    return localStorage.getItem(EFFORT);
  } catch {
    return null;
  }
}

function keepEffort(level) {
  try {
    localStorage.setItem(EFFORT, level);
  } catch {
    // The chat itself still has it.
  }
}

// The chats of one event for as long as the builder is open. The hooks can change between renders, so the chats are handed the latest ones.
export function useBuilder(eventId, hooks) {
  const [chats] = useState(() => createChats({ api: builderApi, eventId }));
  // A logo keeps its see-through parts, which making it smaller would fill in.
  const store = async (file, place) => (await uploadEventImage(eventId, file, { compress: place !== "logo" }))?.url ?? null;
  const drop = (link) => removeOwnEventImage(eventId, link);

  useEffect(() => chats.use({ ...hooks, storePicture: store, dropPicture: drop, usualEffort, onEffort: keepEffort, onUnsent: (items) => returnToDraft(eventId, items) }));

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
