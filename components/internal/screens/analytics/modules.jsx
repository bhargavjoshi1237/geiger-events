"use client";

import { CalendarClock } from "lucide-react";

import {
  nameCol,
  statusCol,
  textCol,
  count,
  statusFilter,
  configFilter,
  nameField,
  statusField,
  c,
  optionsFrom,
} from "@/components/internal/shared/records/builders";
import { DEFAULT_TIME, FREQUENCIES, MAX_RECIPIENTS, REPORT_TYPES, cleanRecipients, nextDue } from "@/lib/analytics/schedule";

// Scheduled Reports, the one record set of Analytics (events.analytics_records); the other items are dashboards.

const REPORT_STATUS_MAP = {
  Active: { label: "Active", variant: "success", dotClass: "bg-emerald-400" },
  Paused: { label: "Paused", variant: "warning", dotClass: "bg-amber-400" },
  Draft: { label: "Draft", variant: "neutral", dotClass: "bg-[#737373]" },
};

const when = (value, zone) => new Date(value).toLocaleString("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// What really happens to a report next, in words.
function nextText(record, info) {
  if (record.status !== "Active") return "Not sending";
  if (info && !info.ready) return "Pick a send time and save it to start sending";
  if (!cleanRecipients(record.config.recipients).length) return "Add a recipient to start sending";
  const zone = info?.zone || undefined;
  const next = nextDue(record.config, zone);
  return next ? when(next, zone) : "";
}

function lastText(info) {
  if (!info?.last_status) return "Not sent yet";
  if (info.last_status === "sent") return `${when(info.last_sent_at, info.zone)}, to ${info.last_people}`;
  return info.last_error ? `${info.last_status === "failed" ? "Failed" : "Trying again"}: ${info.last_error}` : "Sending now";
}

// `events` are the project's events, `schedule` what the server knows about each report by id.
export function reportModule({ events = [], schedule = new Map() } = {}) {
  const eventOptions = [{ value: "all", label: "All events" }, ...events.map((e) => ({ value: e.id, label: e.name }))];
  const zone = [...schedule.values()][0]?.zone;
  const fields = [
    c("type", "Report type", "select", { options: optionsFrom(REPORT_TYPES), hint: "Financial splits refunds and tax out per currency." }),
    c("eventId", "Event", "select", { options: eventOptions, placeholder: "All events" }),
    c("frequency", "How often", "select", { options: optionsFrom(FREQUENCIES), hint: "Weekly goes out on Mondays and monthly on the 1st, for the full days before." }),
    c("time", "Send at", "time", { hint: zone ? `In ${zone.replace(/_/g, " ")} time. It can be up to ten minutes later.` : "In your events' time zone. It can be up to ten minutes later." }),
  ];
  const recipients = c("recipients", "Recipients", "list", { placeholder: "Add an email…", hint: `Up to ${MAX_RECIPIENTS}. Each person gets their own email with the figures and a link to the full table as a CSV file.` });
  return {
    key: "report",
    title: "Scheduled Reports",
    singular: "Report",
    icon: CalendarClock,
    description: "Your figures by email, every day, week or month.",
    createLabel: "Add Report",
    searchPlaceholder: "Search reports…",
    search: (r) => `${r.name} ${r.config.type || ""}`,
    statusMap: REPORT_STATUS_MAP,
    filters: [statusFilter(REPORT_STATUS_MAP), configFilter("type", REPORT_TYPES, "All Types")],
    columns: [
      nameCol((r) => [r.config.type, r.config.frequency].filter(Boolean).join(", ")),
      textCol("recipients", "Recipients", (r) => cleanRecipients(r.config.recipients).length || "None"),
      textCol("next", "Next", (r) => nextText(r, schedule.get(r.id))),
      textCol("last", "Last sent", (r) => lastText(schedule.get(r.id))),
      statusCol(REPORT_STATUS_MAP),
    ],
    stats: (records) => {
      const infos = records.map((r) => schedule.get(r.id)).filter(Boolean);
      return [
        { label: "Reports", value: String(records.length) },
        { label: "Active", value: String(count(records, (r) => r.status === "Active")), footer: `${count(records, (r) => r.status === "Paused")} paused` },
        { label: "Sent last time", value: String(infos.filter((i) => i.last_status === "sent").length) },
        { label: "Failed last time", value: String(infos.filter((i) => i.last_status === "failed").length) },
      ];
    },
    defaults: { status: "Active", config: { type: "Sales", eventId: "all", frequency: "Weekly", time: DEFAULT_TIME, recipients: [] } },
    createFields: [nameField("Report name", "e.g. Weekly sales summary"), ...fields, recipients],
    detail: {
      depth: "light",
      panels: [
        { title: "Report", fields: [nameField("Report name"), statusField(REPORT_STATUS_MAP), ...fields] },
        { title: "Recipients", description: "The report shows what the person who last saved it may see.", fields: [recipients] },
      ],
    },
  };
}
