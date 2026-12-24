"use client";

import React from "react";

import { RecordsScreen } from "@/components/internal/shared/records/records_kit";
import { conferenceApi } from "@/lib/supabase/conference";
import { papersApi } from "@/lib/supabase/papers";
import { partnersApi } from "@/lib/supabase/partners";
import { roomsApi } from "@/lib/supabase/rooms";
import { ExpoPageButton } from "./expo/expo_page_button";
import { ReviewersButton } from "./paper_reviews";
import { CallForPapersButton } from "./paper_tabs";
import { MODULES } from "./modules";

// Bespoke screens that outgrow the flat record list live in their own files and
// are re-exported here: Agenda Builder (event → schedule), Floor Plan & Booths
// (expo halls in the Event Design editor) and Expo Booths (sellable booths + edit
// page).
export { AgendaBuilderScreen } from "./agenda_builder";
export { DisplayBoardsScreen } from "./display_boards";
export { ExpoHallsScreen } from "./expo_halls";
export { ExpoBoothsScreen } from "./expo_booths";
export { CaptionsTranscriptionScreen } from "./captions";
export { VenueSourcingScreen } from "./venue_sourcing";
export { HousingTravelScreen } from "./housing_travel";
export { SpeakerPortalScreen } from "./speaker_portal";

// Thin per-module screen exports over the shared RecordsScreen, one per
// Conference sidebar title (mirrors campaigns/lenses.jsx). Each is wired into
// registry.jsx under the exact sidebar title.

const screen = (key, { api = conferenceApi, headerActions = null } = {}) => {
  const mod = MODULES[key];
  function ModuleScreen() {
    return <RecordsScreen mod={mod} api={api} headerActions={headerActions} />;
  }
  ModuleScreen.displayName = `${mod.singular.replace(/\s+/g, "")}Screen`;
  return ModuleScreen;
};

export const SpeakersScreen = screen("speaker");
export const SponsorsScreen = screen("sponsor", { api: partnersApi, headerActions: <ExpoPageButton /> });
export const SponsorshipPackagesScreen = screen("package", { api: partnersApi });
export const CallForPapersScreen = screen("paper", { api: papersApi, headerActions: ({ reload }) => <><ReviewersButton onChanged={reload} /><CallForPapersButton /></> });
export const CertificatesScreen = screen("certificate");
export const RecordingsScreen = screen("recording");
export const SpeakerBackstageScreen = screen("backstage");
export const LivestreamRoomsScreen = screen("room");
export const WebinarRoomsScreen = screen("webinar", { api: roomsApi });
export const BreakoutRoomsScreen = screen("breakout", { api: roomsApi });
export const SponsorRoomsScreen = screen("sponsor_room", { api: partnersApi, headerActions: <ExpoPageButton /> });
export const SimuliveOnDemandScreen = screen("simulive");
export const AssignAgendaScreen = screen("agenda_assignment");
