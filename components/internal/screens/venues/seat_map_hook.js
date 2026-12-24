"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { getSeatMap, putSections, saveSections, updateSeatMap, updateSeats, updateSection } from "@/lib/supabase/seat_maps";

import { createSeatMapEdits } from "./seat_map_edits";

// How to free a seat that blocks a change; ends every message about one.
export const FREE_SEATS = "Cancel those orders, or release the held seats in the event's box office, then try again.";

const LOCKED = {
  unseat: "Some of these seats are sold or held, so none of them were removed.",
  edit: "That would remove seats that are sold or held, so nothing was changed.",
  undo: "That can't be undone, because it would remove seats that are sold or held.",
  redo: "That can't be done again, because it would remove seats that are sold or held.",
};

const FAILED = {
  floor: "Couldn't save the floor.",
  photo: "Couldn't save the photo.",
  seats: "Couldn't save those seats.",
  add: "Couldn't add the section.",
  duplicate: "Couldn't duplicate that.",
  delete: "Couldn't delete that.",
  unseat: "Couldn't remove those seats.",
  restore: "Couldn't put those seats back.",
  undo: "Couldn't undo that.",
  redo: "Couldn't do that again.",
  reload: "Couldn't load the changed map. Reload the page to see it.",
};

// Tells the person why a change was taken back. One message at a time, so a lost connection doesn't stack them up.
function say(why, { kind, count, reloaded }) {
  const show = (text) => toast.error(text, { id: "seat-map-save" });
  if (why === "stale") {
    show(`Someone else changed this map, so your last change wasn't saved. ${reloaded ? "You're now seeing their version." : "Reload the page to see their version."}`);
  } else if (why === "locked") {
    const deleted = count === 1 ? "This section has seats that are sold or held, so it can't be deleted." : "Some of these seats are sold or held, so the sections can't be deleted.";
    show(`${kind === "delete" ? deleted : LOCKED[kind] || LOCKED.edit} ${FREE_SEATS}`);
  } else {
    show(FAILED[kind] || "Couldn't save the section.");
  }
}

// The map being edited, and everything that can be done to it.
export function useSeatMapEdits(mapId) {
  const [edits] = useState(() =>
    createSeatMapEdits({
      api: {
        load: () => getSeatMap(mapId),
        saveSections: (patches, aspect) => saveSections(mapId, patches, aspect),
        putSections: (change) => putSections(mapId, change),
        updateSeats,
        updateSection,
        saveFloor: (config) => updateSeatMap(mapId, { config }),
      },
      say,
    }),
  );
  const state = useSyncExternalStore(edits.subscribe, edits.get, edits.get);

  useEffect(() => {
    edits.load();
  }, [edits]);

  return [state, edits];
}
