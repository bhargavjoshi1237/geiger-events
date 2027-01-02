"use client";

import { Presentation, Users, Wifi, Network, ListChecks } from "lucide-react";

import BreakoutAssign from "../breakout_assign";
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
  sum,
  statusFilter,
  configFilter,
  nameField,
  statusField,
  c,
  refField,
  optionsFrom,
  pct,
} from "@/components/internal/shared/records/builders";
import { BREAKOUT_KIND_MAP, BREAKOUT_STATUS_MAP } from "../constants";
import { presenceSum, accessSection } from "./shared";

// ---------------------------------------------------------- Breakout Rooms ---
export const BREAKOUT_MODULE = {
  key: "breakout",
  title: "Breakout Rooms",
  singular: "Breakout room",
  icon: Network,
  description:
    "Small groups that split off from a session. Place people in rooms, start the clock, and send every room a message.",
  createLabel: "Add Breakout Room",
  searchPlaceholder: "Search rooms, topics, facilitators…",
  search: (r) => `${r.name} ${r.config.topic || ""} ${r.config.facilitator || ""} ${r.config.parentSession || ""}`,
  statusMap: BREAKOUT_STATUS_MAP,
  filters: [
    statusFilter(BREAKOUT_STATUS_MAP),
    configFilter("kind", ["Discussion", "Workshop", "Networking", "Roundtable"], "All Types"),
  ],
  columns: [
    nameCol((r) => r.config.topic),
    pillCol("kind", "Type", (r) => r.config.kind, BREAKOUT_KIND_MAP),
    textCol("access", "Access", (r) => accessSummary(r.config.access, { sell: false })),
    textCol("facilitator", "Facilitator", (r) => r.config.facilitator),
    textCol("seats", "Placed", (r) => (Number(r.config.capacity) ? `${r._places || 0} / ${Number(r.config.capacity)}` : String(r._places || 0))),
    statusCol(BREAKOUT_STATUS_MAP),
  ],
  usesPresence: true,
  stats: (records, { presence = {} } = {}) => {
    const cap = sum(records, (r) => r.config.capacity);
    // Participants are measured from presence, never typed in.
    const inRooms = presenceSum(records, presence, "liveNow");
    const placed = sum(records, (r) => r._places);
    return [
      { label: "Rooms", value: String(records.length), footer: "All Types" },
      { label: "Open", value: String(count(records, (r) => r.status === "Open")), footer: "Accepting people" },
      { label: "Participants", value: String(inRooms), footer: "In rooms now" },
      { label: "Fill", value: pct(cap ? (placed / cap) * 100 : 0), footer: "Placed, of capacity" },
    ];
  },
  defaults: {
    status: "Draft",
    config: {
      kind: "Discussion", topic: "", facilitator: "", parentSession: "",
      parentSessionId: "", capacity: 0, duration: "", joinUrl: "",
      autoAssign: false, description: "", access: DEFAULT_ACCESS,
    },
  },
  createFields: [
    nameField("Room Name", "e.g. Table 4: Scaling Teams"),
    c("kind", "Type", "select", { options: optionsFrom(["Discussion", "Workshop", "Networking", "Roundtable"]) }),
    c("facilitator", "Facilitator", "text", { placeholder: "Who leads the room" }),
    c("access", "Who can join", "access", { sell: false }),
  ],
  detail: {
    depth: "rich",
    nav: [
      {
        key: "room",
        label: "Room",
        icon: Network,
        desc: "What this room is about and how long it runs.",
        fields: [
          nameField("Room Name"),
          statusField(BREAKOUT_STATUS_MAP),
          c("kind", "Type", "select", { options: optionsFrom(["Discussion", "Workshop", "Networking", "Roundtable"]) }),
          c("topic", "Topic", "text", { placeholder: "What this room discusses" }),
          c("duration", "Duration", "text", { placeholder: "e.g. 25 min" }),
        ],
      },
      {
        key: "facilitator",
        label: "Facilitator & session",
        icon: Presentation,
        desc: "Who leads the room and the main session it splits from.",
        fields: [
          c("facilitator", "Facilitator", "text", { placeholder: "Who leads the room" }),
          refField("parentSessionId", "Parent session", "session", {
            placeholder: "The main session this splits from",
            hint: "Rooms of the same session are filled and timed together, and show on that session's event.",
          }),
        ],
      },
      {
        key: "capacity",
        label: "Capacity",
        icon: Users,
        desc: "How many people the room holds and how they're placed.",
        fields: [
          c("capacity", "Capacity", "number", { placeholder: "e.g. 12", hint: "Leave empty for no limit." }),
          c("autoAssign", "Place people by itself", "switch", { hint: "Someone without a room who opens the Watch page goes to the emptiest room that has this on." }),
        ],
      },
      {
        key: "assign",
        label: "Rounds & roster",
        icon: ListChecks,
        desc: "Place people in the rooms of this session, run the clock, and write to every room.",
        render: ({ record }) => <BreakoutAssign record={record} />,
      },
      accessSection("Who can join. Once people are placed, each sees only their own room.", { sell: false }),
      {
        key: "notes",
        label: "Join & notes",
        icon: Wifi,
        desc: "The join link and any prep notes for the room.",
        fields: [
          c("joinUrl", "Join link", "text", { placeholder: "https://…", hint: "Zoom, Google Meet and Teams links open in a new tab." }),
          c("about", "Text for guests", "textarea", { placeholder: "The question to discuss, what to bring…" }),
          c("description", "Team notes", "textarea", { placeholder: "Format, materials…", hint: "Guests never see this." }),
        ],
      },
    ],
  },
};
