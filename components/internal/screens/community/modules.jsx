"use client";

import React from "react";
import { BarChart3, ClipboardList, ListChecks, Megaphone, MessageSquareText, Users, Vote } from "lucide-react";

import {
  nameCol,
  statusCol,
  textCol,
  count,
  sum,
  statusFilter,
  nameField,
  dateTimeField,
  c,
} from "@/components/internal/shared/records/builders";
import { describeSpec } from "@/lib/audience/resolve";
import { channelsOf } from "@/lib/community/channels";
import { questionsOf } from "@/lib/community/questions";
import { AnnounceBar, AnnounceMessage, AnnounceResults } from "./announce";
import { AnswersPanel } from "./answers_panel";
import { OpenBar } from "./open_bar";
import { QuestionEditor } from "./question_editor";

// Polls, surveys and announcements (events.community_records).

const POLL_STATUS_MAP = {
  Draft: { label: "Draft", variant: "neutral", dotClass: "bg-[#737373]" },
  Live: { label: "Live", variant: "success", dotClass: "bg-emerald-400" },
  Closed: { label: "Closed", variant: "warning", dotClass: "bg-amber-400" },
};
const SURVEY_STATUS_MAP = {
  Draft: { label: "Draft", variant: "neutral", dotClass: "bg-[#737373]" },
  Open: { label: "Open", variant: "success", dotClass: "bg-emerald-400" },
  Closed: { label: "Closed", variant: "warning", dotClass: "bg-amber-400" },
};
const ANNOUNCEMENT_STATUS_MAP = {
  Draft: { label: "Draft", variant: "neutral", dotClass: "bg-[#737373]" },
  Scheduled: { label: "Scheduled", variant: "info", dotClass: "bg-sky-400" },
  Sent: { label: "Sent", variant: "success", dotClass: "bg-emerald-400" },
};

// The audience picker, shared by every module's create dialog + editor. Pick an
// event to unlock ticket/offering/add-on targeting, or keep it project-wide.
const AUDIENCE_HINT =
  "Everyone, or a subset — by event, ticket type, offering, add-on, tag, segment, or specific people.";
const audienceField = (hint = AUDIENCE_HINT) =>
  c("audience", "Audience", "audience", { hint, full: true });

// Summarize a record's config.audience (an audience spec, or legacy
// { eventId, emails } / string) for the list column.
function audienceLabel(aud) {
  if (!aud) return "Everyone";
  return describeSpec(aud);
}

const AUDIENCE_NAV = (verb) => ({
  key: "audience", label: "Audience", icon: Users, desc: `Who is asked to ${verb}. They find it in the guest portal.`,
  fields: [
    c("audience", "", "audience", { full: true }),
    c("membersOnly", `Only they can ${verb}`, "switch", { hint: "On: people sign in to the guest portal first. Off: anyone with the link can." }),
    dateTimeField("endsAt", "Closes by itself", { hint: "Leave it empty to close it by hand." }),
  ],
});

export const MODULES = {
  poll: {
    key: "poll",
    title: "Polls",
    singular: "Poll",
    icon: Vote,
    description: "One quick question. Guests vote on a link or in the guest portal, and you see the result as it comes in.",
    createLabel: "Add poll",
    searchPlaceholder: "Search polls…",
    search: (r) => `${r.name} ${(r.config.options || []).join(" ")}`,
    statusMap: POLL_STATUS_MAP,
    filters: [statusFilter(POLL_STATUS_MAP)],
    columns: [
      nameCol((r) => `${(r.config.options || []).length} options`),
      textCol("votes", "Votes", (r) => (r.responses || 0).toLocaleString("en-US")),
      statusCol(POLL_STATUS_MAP),
    ],
    stats: (records) => [
      { label: "Polls", value: String(records.length), footer: "All Statuses" },
      { label: "Live", value: String(count(records, (r) => r.status === "Live")), footer: "Open now" },
      { label: "Total votes", value: sum(records, (r) => r.responses).toLocaleString("en-US"), footer: "Across polls" },
      { label: "Closed", value: String(count(records, (r) => r.status === "Closed")), footer: "Finished" },
    ],
    defaults: {
      status: "Draft",
      config: { options: [], multiple: false, showResults: true, membersOnly: false, audience: { eventId: "", emails: [] } },
    },
    createFields: [
      nameField("Question", "e.g. Which topic next?"),
      audienceField(),
    ],
    detail: {
      depth: "rich",
      hero: OpenBar,
      heroOwnsTitle: false,
      nav: [
        {
          key: "poll", label: "Poll", icon: ListChecks, desc: "The question and what people can pick.",
          fields: [
            nameField("Question"),
            c("options", "Options", "list", { placeholder: "Add an option…", hint: "If you reword an option after people voted, its votes stay under the old wording." }),
            c("multiple", "People can pick several", "switch"),
            c("showResults", "Show the result after voting", "switch"),
          ],
        },
        AUDIENCE_NAV("vote"),
        { key: "results", label: "Results", icon: BarChart3, desc: "What people voted.", render: ({ record }) => <AnswersPanel record={record} /> },
      ],
    },
  },

  survey: {
    key: "survey",
    title: "Surveys",
    singular: "Survey",
    icon: ClipboardList,
    description: "Several questions with ratings, choices or written answers, on a link or in the guest portal.",
    createLabel: "Add survey",
    searchPlaceholder: "Search surveys…",
    search: (r) => r.name,
    statusMap: SURVEY_STATUS_MAP,
    filters: [statusFilter(SURVEY_STATUS_MAP)],
    columns: [
      nameCol((r) => audienceLabel(r.config.audience)),
      textCol("questions", "Questions", (r) => questionsOf(r).length || ""),
      textCol("responses", "Responses", (r) => (r.responses || 0).toLocaleString("en-US")),
      statusCol(SURVEY_STATUS_MAP),
    ],
    stats: (records) => [
      { label: "Surveys", value: String(records.length), footer: "All Statuses" },
      { label: "Open", value: String(count(records, (r) => r.status === "Open")), footer: "Collecting" },
      { label: "Responses", value: sum(records, (r) => r.responses).toLocaleString("en-US"), footer: "Across surveys" },
      { label: "Closed", value: String(count(records, (r) => r.status === "Closed")), footer: "Finished" },
    ],
    defaults: {
      status: "Draft",
      config: { questions: [], form: [], intro: "", showResults: false, membersOnly: false, audience: { eventId: "", emails: [] } },
    },
    createFields: [nameField("Survey title", "e.g. Post-event feedback"), audienceField()],
    detail: {
      depth: "rich",
      hero: OpenBar,
      heroOwnsTitle: false,
      nav: [
        {
          key: "about", label: "Survey", icon: ClipboardList, desc: "What people see first.",
          fields: [nameField("Survey title"), c("intro", "Introduction", "textarea", { rows: 3, placeholder: "Why you're asking, and how long it takes." }), c("showResults", "Show the totals after answering", "switch", { hint: "Written answers are never shown." })],
        },
        { key: "questions", label: "Questions", icon: ListChecks, desc: "What you ask, in order.", render: ({ record, patch }) => <QuestionEditor record={record} patch={patch} /> },
        AUDIENCE_NAV("answer"),
        { key: "results", label: "Answers", icon: BarChart3, desc: "Totals, and what each person said.", render: ({ record }) => <AnswersPanel record={record} /> },
      ],
    },
  },

  announcement: {
    key: "announcement",
    title: "Announcements",
    singular: "Announcement",
    icon: Megaphone,
    description: "Tell guests something in the guest portal and by notification, and by email or text if you want.",
    createLabel: "Add announcement",
    searchPlaceholder: "Search announcements…",
    search: (r) => `${r.name} ${r.config.body || ""}`,
    statusMap: ANNOUNCEMENT_STATUS_MAP,
    filters: [statusFilter(ANNOUNCEMENT_STATUS_MAP)],
    columns: [
      nameCol((r) => audienceLabel(r.config.audience)),
      textCol("channel", "Reaches people by", (r) => ["Guest portal", ...channelsOf(r.config).map((ch) => (ch === "email" ? "email" : "text"))].join(", ")),
      statusCol(ANNOUNCEMENT_STATUS_MAP),
    ],
    stats: (records) => [
      { label: "Announcements", value: String(records.length), footer: "All Statuses" },
      { label: "Sent", value: String(count(records, (r) => r.status === "Sent")), footer: "Out already" },
      { label: "Scheduled", value: String(count(records, (r) => r.status === "Scheduled")), footer: "Queued" },
      { label: "Draft", value: String(count(records, (r) => r.status === "Draft")), footer: "Unsent" },
    ],
    defaults: {
      status: "Draft",
      config: { body: "", audience: { eventId: "", emails: [] }, channel: "In-app", channels: [], scheduledFor: "" },
    },
    createFields: [
      nameField("Title", "e.g. Doors open at 9am"),
      c("body", "Message", "textarea", { rows: 4 }),
      audienceField("Everyone, or only some guests."),
    ],
    detail: {
      depth: "rich",
      hero: AnnounceBar,
      heroOwnsTitle: false,
      nav: [
        { key: "message", label: "Message", icon: MessageSquareText, desc: "What it says, and how it reaches people.", render: (props) => <AnnounceMessage {...props} /> },
        { key: "audience", label: "Audience", icon: Users, desc: "Who gets it. Once it's sent, this no longer changes anything.", fields: [c("audience", "", "audience", { full: true })] },
        { key: "results", label: "Results", icon: BarChart3, desc: "What happened to each email and text.", render: ({ record }) => <AnnounceResults record={record} /> },
      ],
    },
  },
};
