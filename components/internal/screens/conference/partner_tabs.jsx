"use client";

import React from "react";

import { Textarea } from "@geiger/ui";
import { Field } from "@/components/internal/shared/screen_kit";
import { LinkRows } from "@/components/conference_public/parts";
import { PersonalLinkPanel } from "./personal_link";

// Links guests can open. Older records kept plain text, which still shows as a name without an address.
export function ResourcesField({ record, patch }) {
  const value = (Array.isArray(record.config?.resources) ? record.config.resources : []).map((r) => (typeof r === "string" ? { label: r, url: "" } : { label: r?.label || "", url: r?.url || "" }));
  return <LinkRows value={value} onChange={(resources) => patch({ config: { ...(record.config || {}), resources } })} />;
}

export function PartnerFigures({ record }) {
  const f = record._figures;
  if (!f) return <p className="text-sm text-text-secondary">Visits and leads show here after the page reloads.</p>;
  return (
    <dl className="mb-6 grid max-w-sm grid-cols-2 gap-3">
      {[["Visits", f.visits], ["Leads", f.leads]].map(([label, value]) => (
        <div key={label} className="rounded-lg border border-border bg-surface-card px-4 py-3">
          <dt className="text-xs text-text-secondary">{label}</dt>
          <dd className="text-xl font-semibold tabular-nums text-foreground">{Number(value).toLocaleString("en")}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PartnerLinkTab({ record, patch }) {
  return (
    <div className="space-y-6">
      <PersonalLinkPanel kind="partner" record={record} email={record.config?.contactEmail} />
      <Field label="Message at the top of their page" hint="Optional"><Textarea rows={3} value={record.config?.portalNote || ""} onChange={(e) => patch({ config: { ...(record.config || {}), portalNote: e.target.value } })} placeholder="Build-up starts at 7:00 at the loading dock." /></Field>
    </div>
  );
}
