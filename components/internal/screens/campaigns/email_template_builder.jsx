"use client";

import React from "react";
import { Eye, FileText, LayoutTemplate, Tags } from "lucide-react";

import { Field, SectionCard } from "@/components/internal/shared/screen_kit";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@geiger/ui/select";
import { toBlocks } from "@/lib/messaging/render";
import { createAsset, listAssets, softDeleteAsset, updateAsset } from "@/lib/supabase/campaigns";
import { RecordsScreen } from "../tickets/records_kit";
import { defaultTemplateConfig, TEMPLATE_CATEGORY_OPTIONS } from "./constants";
import { EmailComposer, EmailPreview } from "./message_composer";
import { TagList } from "./tag_list";
import { useMessagingSetup } from "./use_messaging_setup";

const DATA = { list: listAssets, create: createAsset, update: updateAsset, remove: softDeleteAsset };
const KINDS = [{ value: "template", label: "Template", defaultConfig: defaultTemplateConfig }];

function summarize(r) {
  const c = r.config || {};
  const blocks = toBlocks(c).length;
  return `${TEMPLATE_CATEGORY_OPTIONS.find((o) => o.value === c.category)?.label || "General"} · ${blocks ? `${blocks} ${blocks === 1 ? "block" : "blocks"}` : "Empty"}`;
}

function ContentSection({ config, setConfig }) {
  return (
    <EmailComposer
      content={config}
      onChange={(patch) => setConfig({ ...config, ...patch })}
      action={
        <Select value={config.category || "general"} onValueChange={(category) => setConfig({ ...config, category })}>
          <SelectTrigger aria-label="Category" className="h-9 w-40 bg-surface-card"><SelectValue /></SelectTrigger>
          <SelectContent>{TEMPLATE_CATEGORY_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
        </Select>
      }
    />
  );
}

function PreviewSection({ config }) {
  const { sender, events } = useMessagingSetup();
  const [eventId, setEventId] = React.useState("");
  return (
    <div className="space-y-4">
      <Field label="Show it with" className="max-w-sm">
        <Select value={eventId || "none"} onValueChange={(v) => setEventId(v === "none" ? "" : v)}>
          <SelectTrigger className="bg-surface-card"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No event</SelectItem>
            {events.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      <EmailPreview content={config} sender={sender || {}} event={events.find((e) => e.id === eventId) || null} />
    </div>
  );
}

const SECTIONS = [
  { key: "content", label: "Content", icon: FileText, desc: "Build it from blocks. Load it into any email campaign or sequence.", render: ContentSection },
  { key: "preview", label: "Preview", icon: Eye, desc: "How it looks to a made-up reader called Alex.", render: PreviewSection },
  { key: "merge-tags", label: "Tags", icon: Tags, desc: "Put these in a subject or a text. They're filled in for each person.", render: () => <SectionCard><TagList /></SectionCard> },
];

export function EmailTemplateBuilderScreen() {
  return (
    <RecordsScreen
      module="template"
      title="Email Template Builder"
      description="Emails you can use again. Build one here, then load it into a campaign."
      singular="template"
      icon={LayoutTemplate}
      kinds={KINDS}
      summarize={summarize}
      sections={SECTIONS}
      data={DATA}
    />
  );
}

export default EmailTemplateBuilderScreen;
