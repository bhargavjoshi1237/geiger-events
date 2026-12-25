import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";

// The organiser's view of an event's waiting room. Null or false when it couldn't be read or saved; the screen says so.

async function call(name, args) {
  if (!args.p_event || !isSupabaseConfigured()) return null;
  try {
    const { data, error } = await createClient().rpc(name, args);
    if (!error) return data;
    console.error(`[waiting_room.${name}]`, error.message);
  } catch (e) {
    console.error(`[waiting_room.${name}]`, e);
  }
  return null;
}

// { waiting, buying, bought, ranOut, gaveUp, paused }
export const getWaitingOverview = (eventId) => call("waiting_overview", { p_event: eventId });

export const setWaitingPaused = async (eventId, paused) => (await call("pause_waiting_room", { p_event: eventId, p_paused: paused })) === paused;
