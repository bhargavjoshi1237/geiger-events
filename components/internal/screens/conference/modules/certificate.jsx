"use client";

import { Award, BadgeCheck, ListChecks } from "lucide-react";

import {
  nameCol,
  statusCol,
  textCol,
  count,
  sum,
  distinct,
  statusFilter,
  configFilter,
  nameField,
  statusField,
  c,
  optionsFrom,
} from "@/components/internal/shared/records/builders";
import { CertificateIssue, CertificateRule } from "../certificate_tabs";
import { CERTIFICATE_STATUS_MAP } from "../constants";

// ------------------------------------------------------ CEU & Certificates ---
export const CERTIFICATE_MODULE = {
  key: "certificate",
  title: "CEU & Certificates",
  singular: "Certificate",
  icon: Award,
  description:
    "Certificates people earn by being checked in to your event or its sessions, with credit hours, a PDF and a public page to check each one.",
  createLabel: "Add Certificate",
  searchPlaceholder: "Search certificates, bodies…",
  search: (r) => `${r.name} ${r.config.accreditingBody || ""} ${r.config.kind || ""}`,
  statusMap: CERTIFICATE_STATUS_MAP,
  filters: [
    statusFilter(CERTIFICATE_STATUS_MAP),
    configFilter("kind", ["Certificate", "CEU credit"], "All Types"),
  ],
  columns: [
    nameCol((r) => r.config.kind),
    textCol("creditHours", "Credit hours", (r) => r.config.creditHours),
    textCol("accreditingBody", "Accrediting body", (r) => r.config.accreditingBody),
    statusCol(CERTIFICATE_STATUS_MAP),
  ],
  stats: (records) => [
    { label: "Templates", value: String(records.length), footer: "Certificates & CEUs" },
    { label: "Active", value: String(count(records, (r) => r.status === "Active")), footer: "Issuable now" },
    { label: "Credit hours", value: String(sum(records, (r) => r.config.creditHours)), footer: "Total offered" },
    { label: "Bodies", value: String(distinct(records, (r) => r.config.accreditingBody)), footer: "Accrediting" },
  ],
  defaults: {
    status: "Draft",
    config: { kind: "Certificate", creditHours: 0, accreditingBody: "", rule: "event", eventId: "", sessionIds: [], minHours: "", description: "" },
  },
  createFields: [
    nameField("Certificate name", "e.g. Certified Attendee"),
    c("kind", "Type", "select", { options: optionsFrom(["Certificate", "CEU credit"]) }),
    c("creditHours", "Credit hours", "number", { placeholder: "e.g. 8" }),
  ],
  detail: {
    depth: "rich",
    nav: [
      {
        key: "certificate",
        label: "Certificate",
        icon: Award,
        desc: "What it's called, what it says and what it's worth.",
        fields: [
          nameField("Certificate name"),
          statusField(CERTIFICATE_STATUS_MAP),
          c("kind", "Type", "select", { options: optionsFrom(["Certificate", "CEU credit"]) }),
          c("accreditingBody", "Accrediting body", "text", { placeholder: "e.g. IACET", hint: "Printed as you type it. Use it only when that body accredits you." }),
          c("description", "Text on the certificate", "textarea", { placeholder: "e.g. for completing the two-day safety programme" }),
        ],
      },
      {
        key: "rule",
        label: "Who gets it",
        icon: ListChecks,
        desc: "Decided from check-in: the event itself, or the sessions people were scanned into.",
        render: ({ record, patch }) => <CertificateRule record={record} patch={patch} />,
      },
      {
        key: "issued",
        label: "Issued",
        icon: BadgeCheck,
        desc: "Give it to everyone who earned it. Each person gets an email with a page to download it.",
        render: ({ record }) => <CertificateIssue record={record} />,
      },
    ],
  },
};
