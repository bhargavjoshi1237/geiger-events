"use client";

import {
  Radio,
  Wifi,
  CalendarDays,
  MonitorPlay,
  ClipboardCheck,
} from "lucide-react";

import { EventLinkField } from "../detail_fields";
import LiveControl from "../live_control";
import { WebinarRegistration } from "../room_people";
import {
  accessSummary,
  DEFAULT_ACCESS,
} from "@/components/internal/shared/records/access_control";
import {
  nameCol,
  statusCol,
  textCol,
  sum,
  statusFilter,
  configFilter,
  nameField,
  statusField,
  c,
  dateTimeField,
  optionsFrom,
  pct,
} from "@/components/internal/shared/records/builders";
import { WEBINAR_STATUS_MAP } from "../constants";
import {
  mediaSection,
  scheduleLabel,
  presenceSum,
  accessSection,
  salesSection,
} from "./shared";

// ----------------------------------------------------------- Webinar Rooms ---
export const WEBINAR_MODULE = {
  key: "webinar",
  title: "Webinar Rooms",
  singular: "Webinar",
  icon: MonitorPlay,
  description:
    "Online sessions people register for on the event's Watch page, join when it starts, and watch again afterwards.",
  createLabel: "Add Webinar",
  searchPlaceholder: "Search webinars, presenters, platforms…",
  search: (r) => `${r.name} ${r.config.presenter || ""} ${r.config.platform || ""}`,
  statusMap: WEBINAR_STATUS_MAP,
  filters: [
    statusFilter(WEBINAR_STATUS_MAP),
    configFilter("platform", ["Zoom", "YouTube Live", "Google Meet", "Teams", "Custom"], "All platforms"),
  ],
  columns: [
    nameCol((r) => [r.config.platform, r.config.presenter].filter(Boolean).join(" · ")),
    textCol("access", "Access", (r) => accessSummary(r.config.access)),
    textCol("scheduledFor", "Scheduled", scheduleLabel),
    textCol("registration", "Registered", (r) => (Number(r.config.capacity) ? `${r._places || 0} / ${Number(r.config.capacity)}` : String(r._places || 0))),
    textCol("attended", "Attended", (r) => String(r._presence?.uniqueViewers || 0)),
    statusCol(WEBINAR_STATUS_MAP),
  ],
  usesPresence: true,
  stats: (records, { presence = {} } = {}) => {
    const registered = sum(records, (r) => r._places);
    // Attendance is measured from presence, never typed in.
    const attended = presenceSum(records, presence, "uniqueViewers");
    return [
      { label: "Webinars", value: String(records.length), footer: "All Statuses" },
      { label: "Watching", value: String(presenceSum(records, presence, "liveNow")), footer: "In rooms now" },
      { label: "Registered", value: String(registered), footer: "Across webinars" },
      { label: "Show rate", value: pct(registered ? (attended / registered) * 100 : 0), footer: "Attended vs registered" },
    ];
  },
  defaults: {
    status: "Draft",
    config: {
      platform: "Zoom", presenter: "", eventId: "", scheduledFor: "", duration: "",
      capacity: 0, requiresRegistration: true, reminder: "hour",
      registrationUrl: "", joinUrl: "", replayUrl: "", description: "",
      access: DEFAULT_ACCESS,
    },
  },
  createFields: [
    nameField("Webinar title", "e.g. Product Deep-Dive"),
    c("platform", "Platform", "select", { options: optionsFrom(["Zoom", "YouTube Live", "Google Meet", "Teams", "Custom"]) }),
    c("presenter", "Presenter", "text", { placeholder: "e.g. Ada Lovelace" }),
    c("access", "Who can join", "access"),
  ],
  detail: {
    depth: "rich",
    nav: [
      {
        key: "overview",
        label: "Overview",
        icon: MonitorPlay,
        desc: "What this webinar is, when it runs, and who's presenting.",
        fields: [
          nameField("Webinar title"),
          statusField(WEBINAR_STATUS_MAP),
          c("platform", "Platform", "select", { options: optionsFrom(["Zoom", "YouTube Live", "Google Meet", "Teams", "Custom"]) }),
          c("presenter", "Presenter"),
          dateTimeField("startsAt", "Starts at", { hint: "Attendees can join 15 minutes before this." }),
          dateTimeField("endsAt", "Ends at", { hint: "Leave empty to keep the room open until you end it." }),
          c("duration", "Duration", "text", { placeholder: "e.g. 60 min" }),
          c("capacity", "Places", "number", { placeholder: "e.g. 500", hint: "Registration closes when they're taken. Leave empty for no limit." }),
          c("description", "Description", "textarea", { placeholder: "What attendees will learn…" }),
        ],
      },
      {
        key: "live",
        label: "Live",
        icon: Radio,
        desc: "Go live, end the webinar, and watch who's in it.",
        render: ({ record, commit }) => <LiveControl record={record} commit={commit} />,
      },
      accessSection("Who can register for and join this webinar."),
      salesSection,
      {
        key: "registration",
        label: "Registration",
        icon: ClipboardCheck,
        desc: "Whether people register first, the emails they get, and who has registered.",
        render: ({ record, patch }) => <WebinarRegistration record={record} patch={patch} />,
      },
      {
        key: "stream",
        label: "Stream & replay",
        icon: Wifi,
        desc: "The live join link and the on-demand replay.",
        fields: [
          c("joinUrl", "Join link", "text", { placeholder: "https://…", hint: "Given out when the webinar opens, only to people who may join." }),
          c("replayUrl", "Replay link", "text", { placeholder: "https://…", hint: "Shown on the Watch page once the webinar has ended." }),
        ],
      },
      {
        key: "event",
        label: "Event",
        icon: CalendarDays,
        desc: "The webinar shows up on this event's Watch page.",
        render: ({ record, commit }) => (
          <EventLinkField record={record} commit={commit} />
        ),
      },
      mediaSection("Cover", "Cover image", "aspect-video"),
    ],
  },
};
