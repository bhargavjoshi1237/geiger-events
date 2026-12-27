"use client";

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  CalendarCheck,
  Code,
  Share2,
  Languages,
  Video,
  Copy,
  Download,
  Plus,
  Check,
  Calendar,
  Apple,
  Mail,
  Twitter,
  Facebook,
  Linkedin,
  Link2,
  MapPin,
  Monitor,
} from "lucide-react";

import {
  DataTable,
  EditorSectionHeader,
  Field,
  SectionCard,
  SettingsList,
  SettingRow,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { formatDate } from "./sample_data";
import { publicEventCalendarUrl, publicEventUrl, publicWallCalendarUrl } from "@/lib/events/public_url";
import { JOIN_LINK_PLACEHOLDER, joinLink } from "@/lib/guest_emails/copy";
import { buildEventICS, downloadICS, eventCalendarEntry } from "@/lib/portal/calendar";
import { getWallByProject } from "@/lib/supabase/event_wall";
import { useEventConfig } from "@/lib/events/use-event-config";

function ProgressFill({ value }) {
  return (
    <div className="w-[140px] space-y-1.5">
      <div className="h-1.5 overflow-hidden rounded-full bg-border">
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
        />
      </div>
    </div>
  );
}

function CodeBlock({ code }) {
  const copy = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(code).then(
        () => toast.success("Copied to clipboard."),
        () => toast.error("Couldn't copy."),
      );
    }
  };
  return (
    <div className="relative">
      <pre className="whitespace-pre-wrap break-all rounded-lg border border-border bg-background p-4 pr-12 text-xs leading-relaxed text-muted-foreground">
        <code>{code}</code>
      </pre>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Copy code"
        onClick={copy}
        className="absolute right-2 top-2 text-text-secondary hover:bg-surface-active hover:text-foreground"
      >
        <Copy className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

export function AddToCalendarSection({ event }) {
  const entry = eventCalendarEntry(event || {});
  const [wall, setWall] = useState(undefined);
  const projectId = event?.projectId;
  useEffect(() => {
    let alive = true;
    getWallByProject(projectId).then((row) => alive && setWall(row));
    return () => {
      alive = false;
    };
  }, [projectId]);

  return (
    <div className="space-y-6">
      <SectionCard
        title="Calendar button"
        description="Guests see this button on the event page and after booking. The file opens in Google, Apple and Outlook calendars."
      >
        <Button
          variant="outline"
          className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
          disabled={!buildEventICS(entry)}
          onClick={() => downloadICS(entry)}
        >
          <Download className="h-4 w-4" /> Download .ics
        </Button>
        {event?.date ? null : <p className="mt-2 text-xs text-text-secondary">Set the event date first.</p>}
      </SectionCard>

      <SectionCard title="Calendar link" description="Link to the calendar file from your own website or emails. It works while the event is published and not private.">
        <CodeBlock code={publicEventCalendarUrl(event?.id || "")} />
      </SectionCard>

      <SectionCard title="Subscribe link" description="A calendar feed of every public event on your Event Wall, so followers get new ones automatically.">
        {wall?.slug ? (
          <CodeBlock code={publicWallCalendarUrl(wall.slug)} />
        ) : wall === undefined ? (
          <p className="text-sm text-text-secondary">Checking your Event Wall…</p>
        ) : (
          <p className="text-sm text-text-secondary">Set up your Event Wall under Events → Event Wall to get this link.</p>
        )}
      </SectionCard>
    </div>
  );
}

const EMBED_THEMES = {
  dark: { bg: "#171717", text: "#ffffff", sub: "#a3a3a3", button: "#ffffff", label: "#171717" },
  light: { bg: "#ffffff", text: "#171717", sub: "#525252", button: "#171717", label: "#ffffff" },
};

const escapeHtml = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Plain HTML that links to the event page, so it works on any site without a script.
function embedCode({ event, type, theme }) {
  const t = EMBED_THEMES[theme] || EMBED_THEMES.dark;
  const url = publicEventUrl(event?.id || "");
  const button = `<a href="${url}" target="_blank" rel="noopener" style="display:inline-block;padding:10px 18px;border-radius:8px;background:${type === "card" ? t.button : t.bg};color:${type === "card" ? t.label : t.text};font:600 14px system-ui,sans-serif;text-decoration:none">Get tickets</a>`;
  if (type !== "card") return button;
  const sub = [formatDate(event?.date), event?.venue, event?.city].filter(Boolean).join(" · ");
  return `<div style="max-width:320px;padding:20px;border-radius:12px;background:${t.bg};color:${t.text};font-family:system-ui,sans-serif">
  <p style="margin:0 0 4px;font-size:16px;font-weight:600">${escapeHtml(event?.name || "Your event")}</p>
  <p style="margin:0 0 16px;font-size:13px;color:${t.sub}">${escapeHtml(sub)}</p>
  ${button}
</div>`;
}

export function EmbeddableWidgetSection({ event }) {
  const [cfg, , saveCfg] = useEventConfig(event, "embed", {
    type: "button",
    theme: "dark",
  });
  const type = cfg.type === "card" ? "card" : "button";
  const theme = cfg.theme === "light" ? "light" : "dark";
  const setType = (v) => saveCfg({ ...cfg, type: v });
  const setTheme = (v) => saveCfg({ ...cfg, theme: v });
  const code = embedCode({ event, type, theme });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <SectionCard title="Configure">
          <div className="grid gap-4">
            <Field label="Widget type">
              <Select value={type} onValueChange={setType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="button">Ticket button</SelectItem>
                  <SelectItem value="card">Event card</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Theme">
              <Select value={theme} onValueChange={setTheme}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="dark">Dark</SelectItem>
                  <SelectItem value="light">Light</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
        </SectionCard>

        <div className="min-w-0 space-y-6">
          <SectionCard title="Preview">
            <div
              className="flex items-center justify-center rounded-xl border border-dashed border-border bg-background p-10"
              dangerouslySetInnerHTML={{ __html: code }}
            />
          </SectionCard>

          <SectionCard title="Embed code" description="Paste this into your website. The button opens the event page, where guests book.">
            <CodeBlock code={code} />
          </SectionCard>
        </div>
      </div>
    </div>
  );
}

const SHARE_NETWORKS = [
  {
    key: "x",
    title: "X / Twitter",
    icon: Twitter,
    href: (url, text) =>
      `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`,
  },
  {
    key: "facebook",
    title: "Facebook",
    icon: Facebook,
    href: (url) =>
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
  },
  {
    key: "linkedin",
    title: "LinkedIn",
    icon: Linkedin,
    href: (url) =>
      `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
  },
  { key: "copy", title: "Copy link", icon: Link2 },
];

export function SeoSharingSection({ event }) {
  const pageUrl = publicEventUrl(event?.id || "");
  const [seo, setSeo, saveSeo, saving] = useEventConfig(event, "seo", {
    title: `${event?.name || "Event"} · Geiger Events`,
    description:
      event?.summary ||
      `Join us for ${event?.name || "this event"} at ${event?.venue || "the venue"}${
        event?.city && event.city !== "Remote" ? `, ${event.city}` : ""
      }.`,
  });
  const title = seo.title || "";
  const description = seo.description || "";
  const setTitle = (v) => setSeo({ ...seo, title: v });
  const setDescription = (v) => setSeo({ ...seo, description: v });

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SectionCard title="Search & social metadata">
          <div className="grid gap-4">
            <Field
              label="Meta title"
              hint={`${title.length}/60 characters`}
            >
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={70}
              />
            </Field>
            <Field
              label="Meta description"
              hint={`${description.length}/160 characters`}
            >
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="min-h-[200px]"
                maxLength={200}
              />
            </Field>
            <div className="flex justify-end">
              <Button
                disabled={saving}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
                onClick={() => saveSeo(seo, { successMsg: "SEO settings saved." })}
              >
                Save
              </Button>
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Social preview">
          <div className="overflow-hidden rounded-xl border border-border bg-background">
            <div
              className="flex aspect-[1.91/1] items-center justify-center bg-surface-card bg-cover bg-center text-text-tertiary"
              style={event?.coverUrl ? { backgroundImage: `url("${event.coverUrl}")` } : undefined}
            >
              {event?.coverUrl ? null : <MapPin className="h-7 w-7" />}
            </div>
            <div className="space-y-1 p-4">
              <p className="truncate text-[11px] tracking-wide text-text-tertiary">
                {pageUrl.replace(/^https?:\/\//, "")}
              </p>
              <p className="line-clamp-1 text-sm font-semibold text-foreground">
                {title}
              </p>
              <p className="line-clamp-2 text-xs text-text-secondary">
                {description}
              </p>
            </div>
          </div>
        </SectionCard>
      </div>

      <div>
        <div className="mb-4">
          <h3 className="text-base font-semibold text-foreground">Sharing</h3>
          <p className="mt-0.5 text-sm text-text-secondary">
            Share the event page now.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {SHARE_NETWORKS.map((n) => {
            const Icon = n.icon;
            const share = () => {
              if (n.key === "copy") {
                if (typeof navigator !== "undefined" && navigator.clipboard) {
                  navigator.clipboard.writeText(pageUrl).then(
                    () => toast("Link copied."),
                    () => toast.error("Couldn't copy the link."),
                  );
                }
                return;
              }
              if (typeof window !== "undefined") {
                window.open(
                  n.href(pageUrl, seo.title || event?.name || "Event"),
                  "_blank",
                  "noopener,noreferrer",
                );
              }
            };
            return (
              <Button
                key={n.key}
                variant="outline"
                size="sm"
                className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                onClick={share}
              >
                <Icon className="h-4 w-4" /> {n.title}
              </Button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const LANGUAGES = [{ id: "en", name: "English", locale: "en-GB", isDefault: true }];

const ADDABLE_LANGUAGES = [
  { value: "it-IT", name: "Italian" },
  { value: "pt-BR", name: "Portuguese" },
  { value: "nl-NL", name: "Dutch" },
  { value: "ja-JP", name: "Japanese" },
];

export function LocalizationSection({ event, headerItem }) {
  const [langs, , saveLangs] = useEventConfig(event, "languages", LANGUAGES);
  const [open, setOpen] = useState(false);
  const [newLocale, setNewLocale] = useState(ADDABLE_LANGUAGES[0].value);

  const columns = [
    {
      key: "name",
      header: "Language",
      render: (l) => (
        <div className="flex items-center gap-2">
          <span className="font-medium text-foreground">{l.name}</span>
          {l.isDefault ? <Badge variant="info">Default</Badge> : null}
        </div>
      ),
    },
    {
      key: "locale",
      header: "Locale",
      render: (l) => (
        <code className="rounded bg-surface-card px-1.5 py-0.5 text-xs text-muted-foreground">
          {l.locale}
        </code>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Localization"}
        description={headerItem?.desc}
        action={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => setOpen(true)}
          >
            <Plus className="h-4 w-4" /> Add Language
          </Button>
        }
      />
      <DataTable
        columns={columns}
        data={langs}
        getRowKey={(l) => l.id}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add language</DialogTitle>
            <DialogDescription>
              Add a language this event is held in. The page itself isn&apos;t translated.
            </DialogDescription>
          </DialogHeader>
          <Field label="Language">
            <Select value={newLocale} onValueChange={setNewLocale}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ADDABLE_LANGUAGES.map((l) => (
                  <SelectItem key={l.value} value={l.value}>
                    {l.name} ({l.value})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <DialogFooter>
            <Button
              variant="outline"
              className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={() => {
                const picked =
                  ADDABLE_LANGUAGES.find((l) => l.value === newLocale) ||
                  ADDABLE_LANGUAGES[0];
                saveLangs(
                  [
                    ...langs,
                    {
                      id: `l${Date.now()}`,
                      name: picked.name,
                      locale: picked.value,
                      isDefault: false,
                    },
                  ],
                  { successMsg: "Language added." },
                );
                setOpen(false);
              }}
            >
              Add Language
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const FORMATS = [
  { value: "in-person", label: "In-person", icon: MapPin, description: "A physical venue only." },
  { value: "online", label: "Online", icon: Monitor, description: "Stream only, no venue." },
  { value: "hybrid", label: "Hybrid", icon: Video, description: "Both a venue and a livestream." },
];

const TYPE_TO_FORMAT = {
  "In-person": "in-person",
  Online: "online",
  Hybrid: "hybrid",
};

export function HybridModeSection({ event, headerItem, onPatch, onCommit }) {
  const [format, setFormat] = useState(
    TYPE_TO_FORMAT[event?.type] || "hybrid",
  );
  const [hybrid, setHybrid, saveHybrid, saving] = useEventConfig(
    event,
    "hybrid",
    {
      provider: "geiger",
      joinLink: "",
      inPerson: 400,
      online: 2000,
    },
  );
  const setHybridField = (key) => (value) => setHybrid({ ...hybrid, [key]: value });

  const choose = (value) => {
    setFormat(value);
    const type = Object.keys(TYPE_TO_FORMAT).find(
      (k) => TYPE_TO_FORMAT[k] === value,
    );
    if (type) (onCommit || onPatch)?.({ type });
  };

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Hybrid Mode"}
        description={headerItem?.desc}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {FORMATS.map((f) => {
          const Icon = f.icon;
          const active = format === f.value;
          return (
            <button
              key={f.value}
              type="button"
              onClick={() => choose(f.value)}
              className={cn(
                "flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors",
                active
                  ? "border-border-strong bg-surface-card"
                  : "border-border bg-transparent hover:bg-surface-card",
              )}
            >
              <div className="flex w-full items-center justify-between">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface-subtle text-muted-foreground">
                  <Icon className="h-4 w-4" />
                </div>
                {active ? (
                  <span className="flex h-4 w-4 items-center justify-center rounded-full border border-primary bg-primary/15">
                    <Check className="h-3 w-3 text-foreground" />
                  </span>
                ) : null}
              </div>
              <p className="text-sm font-medium text-foreground">{f.label}</p>
              <p className="text-xs text-text-secondary">{f.description}</p>
            </button>
          );
        })}
      </div>

      {format !== "in-person" ? (
        <SectionCard title="Streaming">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Stream provider">
              <Select
                value={hybrid.provider}
                onValueChange={setHybridField("provider")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="geiger">Geiger Live</SelectItem>
                  <SelectItem value="zoom">Zoom</SelectItem>
                  <SelectItem value="youtube">YouTube Live</SelectItem>
                  <SelectItem value="custom">Custom RTMP</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Join link" hint="Emailed to guests with their ticket, in the reminder, and whenever you change it.">
              <Input
                type="url"
                placeholder="https://"
                value={joinLink({ type: "Online", hybrid }) || (hybrid.joinLink?.includes(JOIN_LINK_PLACEHOLDER) ? "" : hybrid.joinLink || "")}
                onChange={(e) => setHybridField("joinLink")(e.target.value)}
              />
            </Field>
          </div>
        </SectionCard>
      ) : null}

      {format === "hybrid" ? (
        <SectionCard
          title="Capacity split"
          description="Cap each audience independently."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="In-person capacity">
              <Input
                type="number"
                value={hybrid.inPerson ?? 0}
                onChange={(e) =>
                  setHybridField("inPerson")(Number(e.target.value) || 0)
                }
              />
            </Field>
            <Field label="Online capacity">
              <Input
                type="number"
                value={hybrid.online ?? 0}
                onChange={(e) =>
                  setHybridField("online")(Number(e.target.value) || 0)
                }
              />
            </Field>
          </div>
        </SectionCard>
      ) : null}

      <div className="flex justify-end">
        <Button
          className="bg-primary text-primary-foreground hover:bg-primary/90"
          disabled={saving}
          onClick={() => saveHybrid(hybrid, { successMsg: "Format settings saved." })}
        >
          Save Settings
        </Button>
      </div>
    </div>
  );
}
