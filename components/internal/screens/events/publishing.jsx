"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Loader2, Globe, Link2, Lock, EyeOff, Check, Copy, LayoutGrid } from "lucide-react";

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
import { publicEventUrl } from "@/lib/events/public_url";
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
                "flex items-center gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors",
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
                  "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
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
        description="Your public events hub, configured under Events → Event Wall."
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

export function CustomUrlSection({ event, headerItem }) {
  const url = publicEventUrl(event?.id || "");
  const copy = () =>
    navigator.clipboard.writeText(url).then(
      () => toast.success("Link copied."),
      () => toast.error("Couldn't copy the link."),
    );

  return (
    <div className="space-y-6">
      <EditorSectionHeader title={headerItem?.label || "Event link"} description={headerItem?.desc} />
      <Field label="Event link" hint="Use this on posters, in emails and on your website. It doesn't change when you rename the event.">
        <div className="flex items-center gap-2">
          <Input readOnly value={url} onFocus={(e) => e.target.select()} />
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={copy}
          >
            <Copy className="h-4 w-4" /> Copy
          </Button>
        </div>
      </Field>
      <p className="text-sm text-text-secondary">Short links and your own domain aren&apos;t available yet.</p>
    </div>
  );
}
