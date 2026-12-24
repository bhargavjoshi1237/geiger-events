import { DEFAULT_TIME, FREQUENCIES, MAX_RECIPIENTS, REPORT_TYPES } from "../../analytics/schedule.js";
import { c, nameField, options, statusField, statuses } from "./builders.js";

// Analytics records (events.analytics_records), ported from components/internal/screens/analytics/modules.jsx.
// Only Scheduled Reports is a record set; the other Analytics screens are read-only dashboards.

export const ANALYTICS_MODULES = [
  {
    id: "analytics.report",
    store: "analytics",
    module: "report",
    section: "analytics",
    title: "Scheduled Reports",
    singular: "Report",
    icon: "calendar-clock",
    description: "Your figures by email, every day, week or month.",
    createLabel: "Add report",
    statuses: statuses({ Active: { variant: "success" }, Paused: { variant: "warning" }, Draft: { variant: "neutral" } }),
    defaults: { status: "Active", config: { type: "Sales", eventId: "all", frequency: "Weekly", time: DEFAULT_TIME, recipients: [] } },
    summary: ["type", "frequency"],
    create: ["name", "type", "frequency", "time", "recipients"],
    panels: [
      {
        title: "Report",
        fields: [
          nameField("Report name", "e.g. Weekly sales summary"),
          statusField(),
          c("type", "Report type", "select", { required: true, options: options(REPORT_TYPES), hint: "Financial splits refunds and tax out per currency." }),
          // One event is picked on the dashboard; from the phone a report can only go back to all of them.
          c("eventId", "Event", "select", { required: true, options: [{ value: "all", label: "All events" }], hint: "To report on one event, pick it on the dashboard. It then shows as unselected here." }),
          c("frequency", "How often", "select", { required: true, options: options(FREQUENCIES), hint: "Weekly goes out on Mondays and monthly on the 1st, for the full days before." }),
          c("time", "Send at", "time", { hint: "In your events' time zone. It can be up to ten minutes later." }),
        ],
      },
      {
        title: "Recipients",
        fields: [c("recipients", "Recipients", "list", { placeholder: "Add an email…", hint: `Up to ${MAX_RECIPIENTS}. Each person gets the figures and a link to the full table as a CSV file.` })],
      },
    ],
    source: "components/internal/screens/analytics/modules.jsx",
  },
];
