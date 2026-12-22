"use client";

import React, { useState } from "react";
import { Loader2, Globe, Link2, Lock, EyeOff, Check, LayoutGrid } from "lucide-react";

import {
  DataTable,
  EditorSectionHeader,
  Field,
  SectionCard,
  SettingsList,
  SettingRow,
  StatusPill,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import { Input } from "@geiger/ui/input";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { EVENT_STATUS_MAP, eventSlug } from "./sample_data";
import { useEventConfig } from "@/lib/events/use-event-config";

const VISIBILITY_TO_LABEL = {
  public: "Public",
  unlisted: "Unlisted",
  private: "Private",
};

const VISIBILITY_OPTIONS = [
  {
    value: "public",
    label: "Public",
    description: "Listed in discovery, search engines, and your organizer page.",
    icon: Globe,
  },
  {
    value: "unlisted",
    label: "Unlisted",
    description: "Only people with the link can find it. Not listed anywhere.",
    icon: Link2,
  },
  {
    value: "private",
    label: "Private",
    description: "Invite-only. Attendees must be signed in and approved.",
    icon: Lock,
  },
];

export function VisibilitySection({ event, headerItem, onPatch, onCommit }) {
  const [visibility, setVisibility] = useState(
    (event?.visibility || "Public").toLowerCase(),
  );
  const [access, setAccess, saveAccess, saving] = useEventConfig(
    event,
    "access",
    { password: false, passwordValue: "", indexing: true, requireSignin: false },
  );
  const setAccessField = (key) => (value) =>
    setAccess({ ...access, [key]: value });

  const choose = (value) => {
    setVisibility(value);
    const label = VISIBILITY_TO_LABEL[value] || "Public";
    (onCommit || onPatch)?.({ visibility: label });
  };

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Visibility"}
        description={headerItem?.desc}
        action={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={saving}
            onClick={() =>
              saveAccess(access, { successMsg: "Visibility settings saved." })
            }
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {saving ? "Saving…" : "Save"}
          </Button>
        }
      />
      <div className="grid gap-3">
        {VISIBILITY_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = visibility === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => choose(opt.value)}
              className={cn(
                "flex items-start gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors",
                active
                  ? "border-border-strong bg-surface-card"
                  : "border-border bg-transparent hover:bg-surface-card",
              )}
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-subtle text-muted-foreground">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">
                  {opt.label}
                </p>
                <p className="text-xs text-text-secondary">{opt.description}</p>
              </div>
              <span
                className={cn(
                  "mt-0.5 flex h-4 w-4 items-center justify-center rounded-full border",
                  active ? "border-primary bg-primary/15" : "border-border",
                )}
              >
                {active ? <Check className="h-3 w-3 text-foreground" /> : null}
              </span>
            </button>
          );
        })}
      </div>

      <SectionCard
        title="Event Wall"
        description="Your public events hub — configured under Events → Event Wall."
      >
        <SettingsList>
          <SettingRow
            icon={LayoutGrid}
            title="List on Event Wall"
            description="Show this event on your public Event Wall page."
            checked={!!event.isListable}
            onCheckedChange={(v) => (onCommit || onPatch)?.({ isListable: v })}
          />
        </SettingsList>
      </SectionCard>

      <SectionCard title="Access & indexing">
        <SettingsList>
          <SettingRow
            icon={Lock}
            title="Password protect"
            description="Require a password before the page loads."
            checked={access.password}
            onCheckedChange={setAccessField("password")}
          />
          {access.password ? (
            <div className="py-3">
              <Field label="Event password">
                <Input
                  placeholder="Set a password"
                  className="max-w-xs"
                  value={access.passwordValue || ""}
                  onChange={(e) =>
                    setAccessField("passwordValue")(e.target.value)
                  }
                />
              </Field>
            </div>
          ) : null}
          <SettingRow
            icon={Globe}
            title="Allow search engine indexing"
            description="Let Google and others list this event in results."
            checked={access.indexing}
            onCheckedChange={setAccessField("indexing")}
          />
          <SettingRow
            icon={EyeOff}
            title="Require sign-in to register"
            description="Attendees must have a Geiger account."
            checked={access.requireSignin}
            onCheckedChange={setAccessField("requireSignin")}
          />
        </SettingsList>
      </SectionCard>
    </div>
  );
}

const REDIRECTS = [
  { id: "r1", from: "/summer-launch", to: "/summer-product-launch", status: "On Sale" },
  { id: "r2", from: "/ama", to: "/founder-ama-live", status: "On Sale" },
];

export function CustomUrlSection({ event, headerItem }) {
  const [url, setUrl, saveUrl, saving] = useEventConfig(event, "url", {
    slug: eventSlug(event),
    domain: "",
  });
  const slug = url.slug || "";
  const setSlug = (next) => setUrl({ ...url, slug: next });

  const columns = [
    {
      key: "from",
      header: "Redirect from",
      render: (r) => (
        <code className="rounded bg-surface-card px-1.5 py-0.5 text-xs text-muted-foreground">
          geiger.events{r.from}
        </code>
      ),
    },
    {
      key: "to",
      header: "To",
      render: (r) => (
        <code className="rounded bg-surface-card px-1.5 py-0.5 text-xs text-muted-foreground">
          {r.to}
        </code>
      ),
    },
    {
      key: "status",
      header: "Event",
      render: (r) => <StatusPill status={r.status} map={EVENT_STATUS_MAP} />,
    },
  ];

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Custom URL"}
        description={headerItem?.desc}
        action={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={saving}
            onClick={() => saveUrl(url, { successMsg: "URL saved." })}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {saving ? "Saving…" : "Save"}
          </Button>
        }
      />
      <Field label="URL slug" hint="Lowercase letters, numbers, and hyphens.">
        <div className="flex items-center overflow-hidden rounded-md border border-border bg-surface-card focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
          <span className="border-r border-border px-3 py-2.5 text-sm text-text-secondary">
            geiger.events/
          </span>
          <input
            value={slug}
            onChange={(e) =>
              setSlug(
                e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
              )
            }
            className="flex-1 bg-transparent px-3 py-2.5 text-sm text-foreground outline-none"
          />
        </div>
      </Field>

      <SectionCard
        title="Custom domain"
        description="Host event pages on your own domain (Pro plan)."
      >
        <Field label="Domain">
          <Input
            placeholder="events.yourbrand.com"
            value={url.domain || ""}
            onChange={(e) => setUrl({ ...url, domain: e.target.value })}
          />
        </Field>
        <Badge variant="warning" className="mt-3">
          Not connected
        </Badge>
      </SectionCard>

      <SectionCard
        title="Redirects"
        description="Old links that point to current events."
        bodyPadding={false}
      >
        <DataTable
          columns={columns}
          data={REDIRECTS}
          getRowKey={(r) => r.id}
          className="rounded-none border-0"
        />
      </SectionCard>
    </div>
  );
}
