"use client";

import {
  Clapperboard,
  Users,
  StickyNote,
  Wifi,
} from "lucide-react";

import { BackstageLineup } from "../backstage_lineup";
import {
  nameCol,
  statusCol,
  textCol,
  count,
  sum,
  statusFilter,
  nameField,
  statusField,
  c,
} from "@/components/internal/shared/records/builders";
import { BACKSTAGE_STATUS_MAP } from "../constants";

const lineupSize = (r) => (r.config.speakerIds?.length || 0) || (r.config.speakers || []).length;

// -------------------------------------------------------- Speaker Backstage ---
export const BACKSTAGE_MODULE = {
  key: "backstage",
  title: "Speaker Backstage",
  singular: "Backstage room",
  icon: Clapperboard,
  description:
    "The green room for each session — line up speakers, run tech checks, and keep the run-of-show handy so nobody goes live unprepared.",
  createLabel: "Add backstage room",
  searchPlaceholder: "Search sessions, speakers, stage managers…",
  search: (r) => `${r.name} ${r.config.sessionTitle || ""} ${(r.config.speakers || []).join(" ")} ${r.config.stageManager || ""}`,
  statusMap: BACKSTAGE_STATUS_MAP,
  filters: [statusFilter(BACKSTAGE_STATUS_MAP)],
  columns: [
    nameCol((r) => r.config.sessionTitle),
    textCol("speakers", "Speakers", (r) => lineupSize(r) || ""),
    textCol("callTime", "Call time", (r) => r.config.callTime),
    textCol("ready", "Tech check", (r) => {
      const checks = ["techMic", "techCamera", "techScreen", "techInternet"];
      const done = checks.filter((k) => r.config[k]).length;
      return `${done}/4`;
    }),
    statusCol(BACKSTAGE_STATUS_MAP),
  ],
  stats: (records) => [
    { label: "Rooms", value: String(records.length), footer: "Green rooms" },
    { label: "Standing by", value: String(count(records, (r) => r.status === "Standing by")), footer: "Ready to go live" },
    { label: "On air", value: String(count(records, (r) => r.status === "On air")), footer: "Live now" },
    { label: "Speakers", value: String(sum(records, lineupSize)), footer: "Backstage" },
  ],
  defaults: {
    status: "Green room",
    config: {
      eventId: "", sessionId: "", speakerIds: [], sessionTitle: "", callTime: "", stageManager: "", joinUrl: "",
      speakers: [], techMic: false, techCamera: false, techScreen: false,
      techInternet: false, runOfShow: "", producerNotes: "",
    },
  },
  createFields: [
    nameField("Room Name", "e.g. Main Stage — Backstage"),
    c("callTime", "Call time", "text", { placeholder: "e.g. 08:30" }),
  ],
  detail: {
    depth: "rich",
    nav: [
      {
        key: "room",
        label: "Room",
        icon: Clapperboard,
        desc: "The room, when speakers should arrive and who runs it.",
        fields: [
          nameField("Room Name"),
          statusField(BACKSTAGE_STATUS_MAP),
          c("callTime", "Call time", "text", { placeholder: "e.g. 08:30" }),
          c("stageManager", "Stage manager", "text", { placeholder: "Who's calling the show" }),
        ],
      },
      {
        key: "lineup",
        label: "Session and line-up",
        icon: Users,
        desc: "The session this room is for and who waits in it. Each speaker sees the call time, run of show and join link on their own page.",
        render: ({ record, patch }) => <BackstageLineup record={record} patch={patch} />,
      },
      {
        key: "tech",
        label: "Tech check",
        icon: Wifi,
        desc: "Confirm each speaker's setup before they go live.",
        fields: [
          c("techMic", "Microphone tested", "switch"),
          c("techCamera", "Camera tested", "switch"),
          c("techScreen", "Screen share tested", "switch"),
          c("techInternet", "Connection stable", "switch"),
        ],
      },
      {
        key: "runofshow",
        label: "Run of show",
        icon: StickyNote,
        desc: "The plan speakers see on their page, and notes only your team sees.",
        fields: [
          c("runOfShow", "Run of show", "textarea", { rows: 8, placeholder: "00:00 Intro · 02:00 Keynote · 32:00 Q&A…" }),
          c("producerNotes", "Producer notes", "textarea", { placeholder: "Cues, reminders, backup plans…" }),
        ],
      },
    ],
  },
};
