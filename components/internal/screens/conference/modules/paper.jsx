"use client";

import { BookOpen, CalendarDays, ClipboardList, Contact, FileText, Gavel } from "lucide-react";

import { EventLinkField } from "../detail_fields";
import { ReviewPanel } from "../paper_reviews";
import { DecisionPanel, LinksField } from "../paper_tabs";
import { PersonalLinkPanel } from "../personal_link";
import { RecordFiles } from "../record_files";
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
  numberSort,
  optionsFrom,
  pct,
} from "@/components/internal/shared/records/builders";
import { PAPER_STATUS_MAP } from "../constants";

// --------------------------------------------------------- Call for Papers ---
export const PAPER_MODULE = {
  key: "paper",
  title: "Call for Papers",
  singular: "Submission",
  icon: FileText,
  description:
    "Talks people sent in. Open the call for an event, ask reviewers for a score, then accept, wait-list or reject. Accepting puts the talk on the agenda as a draft.",
  createLabel: "Add Submission",
  searchPlaceholder: "Search titles, authors, tracks…",
  search: (r) => `${r.name} ${r.config.authorName || ""} ${r.config.track || ""}`,
  statusMap: PAPER_STATUS_MAP,
  filters: [
    statusFilter(PAPER_STATUS_MAP),
    configFilter("format", ["Talk", "Workshop", "Panel"], "All formats"),
  ],
  sorts: [numberSort("score", (r) => r._reviews?.average ?? r.config.score, "Score")],
  // Scores and statuses can change while a proposal is open, so the list is read again on the way back.
  reloadOnBack: true,
  columns: [
    nameCol((r) => r.config.authorName),
    textCol("track", "Track", (r) => r.config.track),
    textCol("format", "Format", (r) => r.config.format),
    textCol("score", "Score", (r) => (r._reviews?.scored ? `${r._reviews.average} of 5` : r.config.score ? `${r.config.score} of 5` : "")),
    textCol("reviews", "Reviewed", (r) => (r._reviews?.asked ? `${r._reviews.scored} of ${r._reviews.asked}` : "")),
    statusCol(PAPER_STATUS_MAP),
  ],
  stats: (records) => [
    { label: "Submissions", value: String(records.length), footer: "Received" },
    { label: "Accepted", value: String(count(records, (r) => r.status === "Accepted")), footer: "On the agenda" },
    { label: "Under review", value: String(count(records, (r) => r.status === "Under review")), footer: "Being scored" },
    { label: "Accept rate", value: pct(records.length ? (count(records, (r) => r.status === "Accepted") / records.length) * 100 : 0), footer: "Of submissions" },
  ],
  defaults: {
    status: "Submitted",
    config: { authorName: "", email: "", track: "", format: "Talk", abstract: "", topics: [] },
  },
  createFields: [
    nameField("Title", "e.g. Scaling Realtime Systems"),
    c("authorName", "Author", "text", { placeholder: "e.g. Grace Hopper" }),
    c("format", "Format", "select", { options: optionsFrom(["Talk", "Workshop", "Panel"]) }),
  ],
  detail: {
    depth: "rich",
    nav: [
      {
        key: "submission",
        label: "Submission",
        icon: FileText,
        desc: "Title, author, track, format, and status.",
        fields: [
          nameField("Title"),
          statusField(PAPER_STATUS_MAP),
          c("authorName", "Author"),
          c("email", "Email", "email", { placeholder: "name@example.com" }),
          c("track", "Track", "text", { placeholder: "e.g. Engineering" }),
          c("format", "Format", "select", { options: optionsFrom(["Talk", "Workshop", "Panel"]) }),
        ],
      },
      {
        key: "abstract",
        label: "Abstract",
        icon: BookOpen,
        desc: "The proposed session's abstract and topics.",
        fields: [
          c("abstract", "Abstract", "textarea", { rows: 8, placeholder: "The full session abstract…" }),
          c("bio", "About the author", "textarea", { rows: 4 }),
          c("topics", "Topics", "list", { placeholder: "Add a topic…" }),
        ],
      },
      {
        key: "event",
        label: "Event",
        icon: CalendarDays,
        desc: "The event this talk is proposed for.",
        render: ({ record, commit }) => <EventLinkField record={record} commit={commit} />,
      },
      {
        key: "review",
        label: "Review",
        icon: ClipboardList,
        desc: "The people who read this talk, their scores and the average.",
        render: ({ record, commit }) => <ReviewPanel key={record.id} record={record} commit={commit} />,
      },
      {
        key: "decision",
        label: "Decision",
        icon: Gavel,
        desc: "Decide and tell the author in one step.",
        render: ({ record, commit }) => <DecisionPanel record={record} commit={commit} />,
      },
      {
        key: "author",
        label: "Author's page",
        icon: Contact,
        desc: "Where the author follows this proposal and sends files. They never see reviewers, scores or comments.",
        render: ({ record }) => (
          <div className="space-y-6">
            <PersonalLinkPanel kind="paper" record={record} email={record.config?.email} />
            <LinksField record={record} />
            <RecordFiles record={record} who="The author" />
          </div>
        ),
      },
    ],
  },
};
