import { c, nameField, options, statusField, statuses } from "./builders.js";

// Community records (events.community_records), ported from components/internal/screens/community/modules.jsx.

const SOURCE = "components/internal/screens/community/modules.jsx";
const CHANNELS = options([{ value: "In-app", label: "Guest portal only" }, { value: "Email", label: "Also by email" }, { value: "SMS", label: "Also by text" }]);
const MEMBERS_ONLY = c("membersOnly", "Only signed-in guests it's meant for", "switch", { hint: "Off: anyone with the link can answer." });
const AUDIENCE_HINT = "Who sees it is set on the dashboard's audience picker.";

export const COMMUNITY_MODULES = [
  {
    id: "community.poll",
    store: "community",
    module: "poll",
    section: "community",
    title: "Polls",
    singular: "Poll",
    icon: "vote",
    description: "One quick question guests vote on, by link or in the guest portal. See the result on the dashboard.",
    createLabel: "Add poll",
    statuses: statuses({ Draft: { variant: "neutral" }, Live: { variant: "success" }, Closed: { variant: "warning" } }),
    defaults: { status: "Draft", config: { options: [], multiple: false, showResults: true, membersOnly: false, audience: { eventId: "", emails: [] } } },
    summary: ["options"],
    create: ["name"],
    panels: [
      { title: "Poll", fields: [nameField("Question", "e.g. Which topic next?"), statusField()] },
      {
        title: "Options",
        fields: [
          c("options", "Options", "list", { placeholder: "Add an option…" }),
          c("multiple", "People can pick several", "switch"),
          c("showResults", "Show the result after voting", "switch"),
          MEMBERS_ONLY,
        ],
      },
      { title: "Audience", fields: [c("audience", "Audience", "audience", { hint: AUDIENCE_HINT })] },
    ],
    source: SOURCE,
  },
  {
    id: "community.survey",
    store: "community",
    module: "survey",
    section: "community",
    title: "Surveys",
    singular: "Survey",
    icon: "clipboard-list",
    description: "Several questions, by link or in the guest portal. Set the answer types and read the answers on the dashboard.",
    createLabel: "Add survey",
    statuses: statuses({ Draft: { variant: "neutral" }, Open: { variant: "success" }, Closed: { variant: "warning" } }),
    defaults: { status: "Draft", config: { questions: [], form: [], intro: "", showResults: false, membersOnly: false, audience: { eventId: "", emails: [] } } },
    summary: ["questions"],
    create: ["name"],
    panels: [
      {
        title: "Survey",
        fields: [
          nameField("Survey title", "e.g. Post-event feedback"),
          statusField(),
          c("intro", "Introduction", "textarea", { placeholder: "Why you're asking, and how long it takes." }),
          c("showResults", "Show the totals after answering", "switch", { hint: "Written answers are never shown." }),
          MEMBERS_ONLY,
        ],
      },
      { title: "Questions", fields: [c("questions", "Questions", "list", { placeholder: "Add a question…", hint: "A new question asks for a written answer until you change its type on the dashboard." })] },
      { title: "Audience", fields: [c("audience", "Audience", "audience", { hint: AUDIENCE_HINT })] },
    ],
    source: SOURCE,
  },
  {
    id: "community.announcement",
    store: "community",
    module: "announcement",
    section: "community",
    title: "Announcements",
    singular: "Announcement",
    icon: "megaphone",
    description: "Tell guests something in the guest portal and by notification, and by email or text if you want.",
    createLabel: "Add announcement",
    statuses: statuses({ Draft: { variant: "neutral" }, Scheduled: { variant: "info" }, Sent: { variant: "success" } }),
    defaults: { status: "Draft", config: { body: "", audience: { eventId: "", emails: [] }, channel: "In-app", channels: [], scheduledFor: "" } },
    summary: ["channel"],
    create: ["name", "body", "channel"],
    panels: [
      {
        title: "Announcement",
        fields: [
          nameField("Title", "e.g. Doors open at 9am"),
          { ...statusField(), hint: "Choosing Sent sends it straight away, and it can't be unsent." },
          c("channel", "How it reaches people", "select", { options: CHANNELS, hint: "Texts need your own Twilio account." }),
          c("scheduledFor", "Scheduled for", "readonly", { hint: "Pick the time on the dashboard." }),
        ],
      },
      { title: "Message", fields: [c("body", "Message", "textarea", { placeholder: "What do you want to tell everyone?" })] },
      { title: "Audience", fields: [c("audience", "Audience", "audience", { hint: AUDIENCE_HINT })] },
    ],
    source: SOURCE,
  },
];
