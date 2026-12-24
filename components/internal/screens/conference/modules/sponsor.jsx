"use client";

import { Contact, FileText, Gift, Handshake, Link2, SquarePen, Store } from "lucide-react";

import {
  avatarNameCol,
  textCol,
  moneyCol,
  count,
  sum,
  nameField,
  c,
  currency,
  numberSort,
  refField,
} from "@/components/internal/shared/records/builders";
import { PartnerFigures, PartnerLinkTab, ResourcesField } from "../partner_tabs";
import { RecordFiles } from "../record_files";
import { mediaSection, imageField } from "./shared";

// -------------------------------------------------------------- Sponsors ---
// Sponsors are deliberately status- and tier-free: a sponsor is just the
// company, its logo, what it does, and the amount committed.
export const SPONSOR_MODULE = {
  key: "sponsor",
  title: "Sponsors",
  singular: "Sponsor",
  icon: Handshake,
  description:
    "Companies backing your events — their logo, a short description, the amount committed, and who to contact.",
  createLabel: "Add sponsor",
  searchPlaceholder: "Search sponsors, contacts…",
  search: (r) =>
    `${r.name} ${r.config.contactName || ""} ${r.config.description || ""}`,
  filters: [],
  sorts: [numberSort("amount", (r) => r.config.amount, "Amount donated")],
  columns: [
    avatarNameCol((r) => r.config.description, { shape: "square" }),
    textCol("contact", "Contact", (r) => r.config.contactName),
    textCol("leads", "Leads", (r) => (r._figures ? String(r._figures.leads) : "")),
    moneyCol("amount", "Amount", (r) => r.config.amount),
  ],
  stats: (records) => [
    { label: "Sponsors", value: String(records.length), footer: "In this project" },
    { label: "Sponsorship", value: currency(sum(records, (r) => r.config.amount)), footer: "Total committed" },
    { label: "Average", value: currency(records.length ? sum(records, (r) => r.config.amount) / records.length : 0), footer: "Per sponsor" },
    { label: "With a logo", value: String(count(records, (r) => !!r.coverUrl)), footer: "Ready for the event page" },
  ],
  defaults: {
    // Not surfaced anywhere — the column is NOT NULL, so keep it constant.
    status: "Active",
    config: { amount: 0, contactName: "", contactEmail: "", website: "", description: "", benefits: [] },
  },
  createFields: [
    nameField("Company name", "e.g. Northwind Labs"),
    c("description", "Description", "textarea", {
      placeholder: "What they do, and what the sponsorship covers…",
    }),
    imageField("Logo", "Shown on the event page and in sponsor reporting.", "aspect-[16/9]"),
  ],
  detail: {
    depth: "rich",
    nav: [
      {
        key: "details",
        label: "Details",
        icon: SquarePen,
        desc: "The company, what they do, and the committed amount.",
        fields: [
          nameField("Company name"),
          c("amount", "Amount", "number", { placeholder: "e.g. 15000" }),
          refField("packageId", "Package", "package", { placeholder: "No package" }),
          c("description", "Description", "textarea", {
            placeholder: "What they do, and what the sponsorship covers…",
          }),
        ],
      },
      {
        key: "contact",
        label: "Contact",
        icon: Contact,
        desc: "Who to reach and where to find them.",
        fields: [
          c("contactName", "Contact name"),
          c("contactEmail", "Email", "email", { placeholder: "name@example.com" }),
          c("website", "Website", "text", { placeholder: "https://…" }),
        ],
      },
      {
        key: "benefits",
        label: "Benefits",
        icon: Gift,
        desc: "What this sponsorship includes.",
        fields: [c("benefits", "Benefits", "list", { placeholder: "Add a benefit…" })],
      },
      {
        key: "page",
        label: "On the event page",
        icon: Store,
        desc: "What guests see on the sponsors and expo page of the events this sponsor is confirmed for.",
        fields: [
          c("ctaLabel", "Button text", "text", { placeholder: "e.g. Book a demo" }),
          c("ctaUrl", "Button link", "text", { placeholder: "https://…" }),
          c("videoUrl", "Video", "text", { placeholder: "YouTube, Vimeo or a video file" }),
          c("reps", "People at the stand", "list", { placeholder: "Add a name…" }),
        ],
      },
      {
        key: "resources",
        label: "Links to share",
        icon: Link2,
        desc: "Brochures and pages guests can open from the sponsor's place on the event page.",
        render: ({ record, patch }) => <ResourcesField record={record} patch={patch} />,
      },
      {
        key: "portal",
        label: "Their own page",
        icon: Contact,
        desc: "A private link where the sponsor adds their logo, text, video and links, and collects the people who visit them.",
        render: ({ record, patch }) => <><PartnerFigures record={record} /><PartnerLinkTab record={record} patch={patch} /></>,
      },
      {
        key: "files",
        label: "Files",
        icon: FileText,
        desc: "Artwork and documents, private to your team and this sponsor.",
        render: ({ record }) => <RecordFiles record={record} who="The sponsor" />,
      },
      mediaSection("Logo", "Logo", "aspect-[16/9]"),
    ],
  },
};
