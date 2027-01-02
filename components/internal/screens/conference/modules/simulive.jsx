"use client";

import {
  SquarePen,
  PlayCircle,
  CalendarDays,
  CirclePlay,
  ClipboardCheck,
} from "lucide-react";

import { EventLinkField, RecordingVideoField } from "../detail_fields";
import {
  accessSummary,
  DEFAULT_ACCESS,
} from "@/components/internal/shared/records/access_control";
import {
  nameCol,
  statusCol,
  pillCol,
  textCol,
  count,
  statusFilter,
  configFilter,
  nameField,
  statusField,
  c,
  dateTimeField,
  refField,
  optionsFrom,
} from "@/components/internal/shared/records/builders";
import { SIMULIVE_MODE_MAP, SIMULIVE_STATUS_MAP } from "../constants";
import { mediaSection, scheduleLabel, presenceSum, salesSection } from "./shared";

// ------------------------------------------------------ Simulive & On-demand ---
export const SIMULIVE_MODULE = {
  key: "simulive",
  title: "Simulive & On-demand",
  singular: "Broadcast",
  icon: CirclePlay,
  description:
    "Recorded videos that play as if live from a set time, then stay available. They show on the event's Watch page.",
  createLabel: "Add Broadcast",
  searchPlaceholder: "Search broadcasts, sessions, speakers…",
  search: (r) => `${r.name} ${r.config.session || ""} ${r.config.speaker || ""} ${r.config.mode || ""}`,
  statusMap: SIMULIVE_STATUS_MAP,
  filters: [
    statusFilter(SIMULIVE_STATUS_MAP),
    configFilter("mode", ["Simulive", "On-demand", "Encore"], "All modes"),
  ],
  columns: [
    nameCol((r) => [r.config.session, r.config.speaker].filter(Boolean).join(" · ")),
    pillCol("mode", "Mode", (r) => r.config.mode, SIMULIVE_MODE_MAP),
    textCol("access", "Access", (r) => accessSummary(r.config.access)),
    textCol("premiereAt", "Premiere", scheduleLabel),
    textCol("viewers", "Viewers", (r) => (r._presence?.uniqueViewers || 0).toLocaleString("en-US")),
    statusCol(SIMULIVE_STATUS_MAP),
  ],
  usesPresence: true,
  stats: (records, { presence = {} } = {}) => [
    { label: "Broadcasts", value: String(records.length), footer: "All modes" },
    { label: "Premiering", value: String(count(records, (r) => r.status === "Premiering")), footer: "As-live now" },
    { label: "Available", value: String(count(records, (r) => r.status === "Available")), footer: "On demand" },
    { label: "Viewers", value: String(presenceSum(records, presence, "uniqueViewers")), footer: "Measured, all time" },
  ],
  defaults: {
    status: "Draft",
    config: {
      mode: "Simulive", videoUrl: "", premiereAt: "", duration: "", gated: false,
      session: "", speaker: "", sessionId: "", speakerId: "", eventId: "",
      captionsOn: false, description: "", access: DEFAULT_ACCESS,
    },
  },
  createFields: [
    nameField("Title", "e.g. Opening Keynote (Encore)"),
    c("mode", "Mode", "select", { options: optionsFrom(["Simulive", "On-demand", "Encore"]) }),
    c("videoUrl", "Content", "text", {
      placeholder: "https://… (YouTube, Vimeo, or .mp4)",
      hint: "It plays from this link; nothing is copied.",
    }),
    c("access", "Who can watch", "access"),
  ],
  detail: {
    depth: "rich",
    nav: [
      {
        key: "details",
        label: "Details",
        icon: SquarePen,
        desc: "What plays, in which mode, and when it premieres.",
        fields: [
          nameField("Title"),
          statusField(SIMULIVE_STATUS_MAP),
          c("mode", "Mode", "select", { options: optionsFrom(["Simulive", "On-demand", "Encore"]) }),
          refField("sessionId", "Session", "session"),
          refField("speakerId", "Speaker", "speaker"),
          dateTimeField("startsAt", "Premiere time", { hint: "Everyone who joins later starts at the same moment as the rest. Afterwards people can watch from the beginning." }),
          c("duration", "Duration", "text", { placeholder: "e.g. 42:15", hint: "Tells us when the premiere is over." }),
          c("description", "Description", "textarea", { placeholder: "Shown alongside the player…" }),
        ],
      },
      {
        key: "video",
        label: "Video",
        icon: PlayCircle,
        desc: "The link the video plays from.",
        render: ({ record, commit }) => <RecordingVideoField record={record} commit={commit} />,
      },
      {
        key: "access",
        label: "Access",
        icon: ClipboardCheck,
        desc: "Who can watch this broadcast.",
        fields: [
          c("access", "Who can watch", "access"),
          c("captionsOn", "Start with captions on", "switch", { hint: "For YouTube videos that have captions. For video files, add captions under Captions & Transcription." }),
        ],
      },
      salesSection,
      {
        key: "event",
        label: "Event",
        icon: CalendarDays,
        desc: "The broadcast shows up on this event's Watch page.",
        render: ({ record, commit }) => (
          <EventLinkField record={record} commit={commit} />
        ),
      },
      mediaSection("Thumbnail", "Thumbnail", "aspect-video"),
    ],
  },
};
