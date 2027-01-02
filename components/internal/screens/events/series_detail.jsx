"use client";

import React, { useMemo, useState } from "react";
import {
  LayoutDashboard,
  CalendarDays,
  SlidersHorizontal,
  Repeat,
  Send,
  Ticket,
  Plus,
  ArrowUp,
  ArrowDown,
  X,
  ExternalLink,
  CalendarPlus,
  Copy,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";

import { EditorShell } from "@/components/internal/shared/editor_shell";
import {
  EditorSectionHeader,
  SectionCard,
  StatGrid,
  DataTable,
  StatusPill,
  EmptyState,
  SettingsList,
  SettingRow,
  Field,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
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
import { datesToCreate, seriesRule } from "@/lib/events/recurrence";
import { publicSeriesUrl } from "@/lib/events/series_url";
import { useEventAccess } from "@/lib/events/use-event-access";
import { postJson } from "@/lib/messaging/post_json";
import { uploadWallImage } from "@/lib/supabase/storage";
import { ImageField } from "../checkin/badge/image_field";
import {
  EVENT_STATUS_MAP,
  SERIES_CADENCE_OPTIONS,
  SERIES_STATUS_OPTIONS,
  SERIES_VISIBILITY_OPTIONS,
  currency,
  formatDate,
} from "./sample_data";
import { EventDatePicker } from "./date_time_fields";
import { RepeatEnds, RepeatOptions } from "./recurring_clone";
import { SeriesSeasonTickets } from "./series_season_tickets";

const FORMAT_OPTIONS = [
  { value: "In-person", label: "In-person" },
  { value: "Online", label: "Online" },
  { value: "Hybrid", label: "Hybrid" },
];

const TABS = [
  {
    key: "overview",
    label: "Overview",
    icon: LayoutDashboard,
    desc: "How the series is performing across every event in the run.",
  },
  {
    key: "events",
    label: "Events",
    icon: CalendarDays,
    desc: "Add existing events or spin up a new one. Reorder with the arrows. That's the order attendees follow.",
    ownHeader: true,
  },
  {
    key: "defaults",
    label: "Shared Defaults",
    icon: SlidersHorizontal,
    desc: "New events created in this series inherit these. Optionally push them onto every existing event too.",
  },
  {
    key: "cadence",
    label: "Cadence",
    icon: Repeat,
    desc: "How often the series repeats. Coming dates are created as real events.",
  },
  {
    key: "seasontickets",
    label: "Season Tickets",
    icon: Ticket,
    desc: "One purchase that holds the same seat at every event.",
  },
  {
    key: "publishing",
    label: "Publishing",
    icon: Send,
    desc: "Status, visibility, and the public follow page for this series.",
  },
];

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
};

export function SeriesDetailScreen({
  series,
  events,
  onBack,
  onPatchSeries,
  onMergeSettings,
  onSetEventSeries,
  onPatchEvent,
  onScheduleSaved,
  onCreateEventInSeries,
  onOpenEvent,
}) {
  const [addOpen, setAddOpen] = useState(false);

  const members = useMemo(() => {
    const inSeries = events.filter((e) => e.seriesId === series.id);
    const order = series.settings?.eventOrder || [];
    const rank = (id) => {
      const i = order.indexOf(id);
      return i === -1 ? Number.MAX_SAFE_INTEGER : i;
    };
    return [...inSeries].sort((a, b) => {
      const d = rank(a.id) - rank(b.id);
      if (d !== 0) return d;
      return (a.date || "").localeCompare(b.date || "");
    });
  }, [events, series]);

  const available = useMemo(
    () => events.filter((e) => !e.seriesId),
    [events],
  );

  const move = (index, dir) => {
    const next = [...members];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onMergeSettings({ eventOrder: next.map((e) => e.id) });
  };

  return (
    <EditorShell
      back={{ label: "Event Series", onClick: onBack }}
      title={series.name}
      status={series.status}
      statusMap={EVENT_STATUS_MAP}
      meta={`${series.cadence} · ${members.length} event${members.length === 1 ? "" : "s"}`}
      nav={TABS}
      defaultSection="overview"
      after={
        <AddEventsDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          available={available}
          onAttach={(id) => onSetEventSeries(id, series.id)}
        />
      }
    >
      {({ active, activeItem }) => (
        <>
          {active === "overview" && (
            <OverviewTab
              series={series}
              members={members}
              onPatchSeries={onPatchSeries}
              onMergeSettings={onMergeSettings}
            />
          )}
          {active === "events" && (
            <EventsTab
              headerItem={activeItem}
              series={series}
              members={members}
              available={available}
              onAdd={() => setAddOpen(true)}
              onRemove={(id) => onSetEventSeries(id, null)}
              onCreate={() => onCreateEventInSeries(series.id)}
              onOpen={onOpenEvent}
              onMove={move}
            />
          )}
          {active === "defaults" && (
            <DefaultsTab
              series={series}
              members={members}
              onMergeSettings={onMergeSettings}
              onPatchEvent={onPatchEvent}
            />
          )}
          {active === "cadence" && (
            <CadenceTab series={series} members={members} onSaved={onScheduleSaved} />
          )}
          {active === "seasontickets" && (
            <SeriesSeasonTickets series={series} members={members} />
          )}
          {active === "publishing" && (
            <PublishingTab series={series} onPatchSeries={onPatchSeries} onMergeSettings={onMergeSettings} />
          )}
        </>
      )}
    </EditorShell>
  );
}

function SeriesPicture({ series, onMergeSettings }) {
  const saved = series.settings?.coverUrl || "";
  const [draft, setDraft] = useState(null);

  const keep = (next) => {
    const coverUrl = next.trim();
    if (coverUrl && !/^https:\/\//i.test(coverUrl)) {
      toast.error("Use a picture address that starts with https://.");
      return;
    }
    setDraft(null);
    if (coverUrl !== saved) onMergeSettings({ coverUrl });
  };

  const upload = async (file) => {
    const image = await uploadWallImage(series.projectId, file);
    if (image?.url) keep(image.url);
    else toast.error("Couldn't upload that image.");
  };

  return (
    <div className="space-y-2" onBlur={() => draft !== null && keep(draft)}>
      <ImageField
        label="Picture"
        value={draft ?? saved}
        onChange={(next) => (next ? setDraft(next) : keep(""))}
        onUpload={upload}
      />
      <p className="text-xs text-text-tertiary">
        Shown on the public follow page. Without one, the page uses the next event&apos;s cover.
      </p>
    </div>
  );
}

function OverviewTab({ series, members, onPatchSeries, onMergeSettings }) {
  const [name, setName] = useState(series.name);
  const [description, setDescription] = useState(series.description);

  const stats = useMemo(() => {
    const capacity = members.reduce((s, e) => s + (e.capacity || 0), 0);
    const sold = members.reduce((s, e) => s + (e.sold || 0), 0);
    const revenue = members.reduce((s, e) => s + (e.revenue || 0), 0);
    const upcoming = members
      .map((e) => e.date)
      .filter(Boolean)
      .sort()
      .find((d) => d >= todayISO());
    return [
      { label: "Events", value: String(members.length) },
      { label: "Capacity", value: capacity.toLocaleString("en-US") },
      { label: "Tickets sold", value: sold.toLocaleString("en-US") },
      { label: "Revenue", value: currency(revenue) },
      { label: "Next event", value: upcoming ? formatDate(upcoming) : "—" },
    ];
  }, [members]);

  return (
    <div className="space-y-6">
      <StatGrid stats={stats} columns={5} />
      <SectionCard
        title="Series details"
        description="Name and describe this series. It's how attendees recognise the run."
      >
        <div className="grid gap-4">
          <Field label="Series name">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name !== series.name && onPatchSeries({ name })}
            />
          </Field>
          <Field label="Description">
            <Textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={() =>
                description !== series.description &&
                onPatchSeries({ description })
              }
              placeholder="What ties these events together?"
            />
          </Field>
          <SeriesPicture series={series} onMergeSettings={onMergeSettings} />
        </div>
      </SectionCard>
    </div>
  );
}

function EventsTab({
  headerItem,
  series,
  members,
  available,
  onAdd,
  onRemove,
  onCreate,
  onOpen,
  onMove,
}) {
  const columns = [
    {
      key: "order",
      header: "#",
      className: "w-12",
      render: (e) => (
        <span className="text-sm tabular-nums text-text-secondary">{members.findIndex((m) => m.id === e.id) + 1}</span>
      ),
    },
    {
      key: "name",
      header: "Event",
      render: (e) => (
        <div className="flex flex-col gap-1">
          <span className="font-medium text-foreground">{e.name}</span>
          <span className="text-xs text-text-secondary">
            {formatDate(e.date)} · {e.time} · {e.venue}
          </span>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (e) => <StatusPill status={e.status} map={EVENT_STATUS_MAP} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (e) => {
        const i = members.findIndex((m) => m.id === e.id);
        return (
        <div
          className="flex items-center justify-end gap-1"
          onClick={(ev) => ev.stopPropagation()}
        >
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Move up"
            title="Move up"
            disabled={i === 0}
            className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => onMove(i, -1)}
          >
            <ArrowUp className="h-4 w-4" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Move down"
            title="Move down"
            disabled={i === members.length - 1}
            className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => onMove(i, 1)}
          >
            <ArrowDown className="h-4 w-4" />
          </Button>
          <span aria-hidden className="mx-1 h-4 w-px bg-border" />
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Open event"
            className="text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => onOpen(e.id)}
          >
            <ExternalLink className="h-4 w-4" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Remove from series"
            className="text-red-600 dark:text-red-400 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
            onClick={() => onRemove(e.id)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <EditorSectionHeader
        title={headerItem?.label || "Events"}
        description={headerItem?.desc}
        action={
          <>
            <Button
              variant="outline"
              className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
              onClick={onAdd}
              disabled={available.length === 0}
            >
              <Plus className="h-4 w-4" /> Add Existing
            </Button>
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={onCreate}
            >
              <CalendarPlus className="h-4 w-4" /> New Event
            </Button>
          </>
        }
      />
      <DataTable
        columns={columns}
        data={members}
        getRowKey={(e) => e.id}
        onRowClick={(e) => onOpen(e.id)}
        empty={
          <EmptyState
            icon={CalendarDays}
            title="No events in this series yet"
            description="Add an existing event or create a new one to start building the run."
            action={
              <Button
                size="sm"
                className="bg-primary text-primary-foreground hover:bg-primary/90"
                onClick={onCreate}
              >
                <CalendarPlus className="h-4 w-4" /> New Event
              </Button>
            }
          />
        }
      />
    </div>
  );
}

function AddEventsDialog({ open, onOpenChange, available, onAttach }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-background">
        <DialogHeader>
          <DialogTitle>Add events to series</DialogTitle>
          <DialogDescription>
            Pick standalone events to pull into this series.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-80 space-y-1.5 overflow-y-auto">
          {available.length === 0 ? (
            <p className="px-1 py-6 text-center text-sm text-text-secondary">
              Every event already belongs to a series.
            </p>
          ) : (
            available.map((e) => (
              <div
                key={e.id}
                className="flex items-center justify-between rounded-lg border border-border bg-surface-subtle px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {e.name}
                  </p>
                  <p className="truncate text-xs text-text-secondary">
                    {formatDate(e.date)} · {e.venue}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="shrink-0 text-muted-foreground hover:bg-surface-active hover:text-foreground"
                  onClick={() => onAttach(e.id)}
                >
                  <Plus className="h-4 w-4" /> Add
                </Button>
              </div>
            ))
          )}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => onOpenChange(false)}
          >
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DefaultsTab({ series, members, onMergeSettings, onPatchEvent }) {
  const d = series.settings?.defaults || {};
  const [draft, setDraft] = useState({
    type: d.type || "In-person",
    visibility: d.visibility || "Public",
    timezone: d.timezone || "Europe/London",
    organizer: d.organizer || "",
    capacity: d.capacity ? String(d.capacity) : "",
  });

  const set = (k) => (value) => setDraft((s) => ({ ...s, [k]: value }));

  const toDefaults = () => ({
    type: draft.type,
    visibility: draft.visibility,
    timezone: draft.timezone,
    organizer: draft.organizer,
    capacity: Number(draft.capacity) || 0,
  });

  const save = () => onMergeSettings({ defaults: toDefaults() });

  const applyToAll = () => {
    const defaults = toDefaults();
    onMergeSettings({ defaults });
    const patch = {
      type: defaults.type,
      visibility: defaults.visibility,
      timezone: defaults.timezone,
    };
    if (defaults.organizer) patch.organizer = defaults.organizer;
    if (defaults.capacity) patch.capacity = defaults.capacity;
    members.forEach((e) => onPatchEvent(e.id, patch));
  };

  return (
    <SectionCard>
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Format">
            <Select value={draft.type} onValueChange={set("type")}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FORMAT_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Visibility">
            <Select value={draft.visibility} onValueChange={set("visibility")}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SERIES_VISIBILITY_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Organizer">
            <Input
              value={draft.organizer}
              onChange={(e) => set("organizer")(e.target.value)}
              placeholder="e.g. Ava Mitchell"
            />
          </Field>
          <Field label="Default capacity">
            <Input
              type="number"
              min={0}
              value={draft.capacity}
              onChange={(e) => set("capacity")(e.target.value)}
              placeholder="e.g. 120"
            />
          </Field>
        </div>
        <Field label="Time zone">
          <Input
            value={draft.timezone}
            onChange={(e) => set("timezone")(e.target.value)}
            placeholder="Europe/London"
          />
        </Field>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={applyToAll}
            disabled={members.length === 0}
          >
            Apply To All {members.length} Events
          </Button>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={save}
          >
            Save Defaults
          </Button>
        </div>
      </div>
    </SectionCard>
  );
}

const UNITS = [
  { value: "daily", label: "Days" },
  { value: "weekly", label: "Weeks" },
  { value: "monthly", label: "Months" },
];

// The series' schedule: one event is the pattern, and each coming date becomes a copy of it.
function CadenceTab({ series, members, onSaved }) {
  const { canEdit, canPublish } = useEventAccess();
  const saved = series.settings?.recurrence || {};
  const [cadence, setCadence] = useState(series.cadence);
  const [rule, setRule] = useState(() => ({ ...seriesRule(series.cadence, saved), anchorDate: saved.anchorDate || "", templateEventId: saved.templateEventId || "" }));
  const [saving, setSaving] = useState(false);
  const set = (key) => (value) => setRule((r) => ({ ...r, [key]: value }));
  const pattern = members.find((e) => e.id === rule.templateEventId);
  const next = rule.anchorDate ? datesToCreate({ ...seriesRule(cadence, rule), active: true }, rule.anchorDate, { timezone: pattern?.timezone, taken: members.map((e) => e.date) }).slice(0, 12) : [];

  const save = async (active) => {
    if (active && rule.ends === "on" && !rule.until) {
      toast.error("Choose the last possible date.");
      return;
    }
    setSaving(true);
    const res = await postJson("/api/events/recurring", { seriesId: series.id, cadence, rule: { ...rule, active } });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    setRule((r) => ({ ...r, ...res.rule, anchorDate: res.rule.anchorDate || "", templateEventId: res.rule.templateEventId || "" }));
    toast.success(!active ? "Schedule saved. No events are created while it's off." : res.created.length ? `${res.created.length} ${res.created.length === 1 ? "event" : "events"} created.` : "Schedule saved. No new dates are due yet.");
    onSaved({ cadence, recurrence: res.rule, created: res.created.length });
  };

  return (
    <div className="space-y-6">
      <SectionCard title="Schedule" description="Pick the event to copy. Each date becomes its own event in this series, with its own tickets and guests.">
        <div className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Event to copy" hint={members.length ? undefined : "Add an event to this series first."}>
              <Select value={rule.templateEventId} disabled={!canEdit || !members.length} onValueChange={set("templateEventId")}>
                <SelectTrigger><SelectValue placeholder="Choose an event" /></SelectTrigger>
                <SelectContent>{members.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}{e.date ? ` · ${formatDate(e.date)}` : ""}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="First date">
              <EventDatePicker value={rule.anchorDate} onChange={set("anchorDate")} />
            </Field>
            <Field label="Repeats">
              <Select value={cadence} disabled={!canEdit} onValueChange={setCadence}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{SERIES_CADENCE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            {cadence === "Custom" ? (
              <Field label="Every">
                <div className="flex gap-2">
                  <Input type="number" min={1} max={99} disabled={!canEdit} aria-label="How many" className="w-20" value={rule.interval} onChange={(e) => set("interval")(e.target.value)} />
                  <Select value={rule.freq} disabled={!canEdit} onValueChange={set("freq")}>
                    <SelectTrigger aria-label="Unit"><SelectValue /></SelectTrigger>
                    <SelectContent>{UNITS.map((u) => <SelectItem key={u.value} value={u.value}>{u.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </Field>
            ) : null}
          </div>
          <RepeatEnds rule={rule} set={set} disabled={!canEdit} />
          <RepeatOptions rule={rule} set={set} disabled={!canEdit} canPublish={canPublish} />
          {canEdit ? (
            <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
              <Button variant="outline" disabled={saving} onClick={() => save(false)}>{rule.active ? "Stop Creating Events" : "Save Without Creating"}</Button>
              <Button disabled={saving || !rule.anchorDate || !rule.templateEventId} onClick={() => save(true)}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {rule.active ? "Save Schedule" : "Create Events"}
              </Button>
            </div>
          ) : null}
        </div>
      </SectionCard>

      <SectionCard title="Next dates to create" bodyPadding={false}>
        {next.length ? (
          <ul className="divide-y divide-border">
            {next.map((d) => <li key={d} className="px-5 py-3 text-sm text-foreground">{formatDate(d)}</li>)}
          </ul>
        ) : (
          <EmptyState icon={Repeat} title={rule.anchorDate ? "Every date is created" : "Choose a first date"} description={rule.anchorDate ? "New ones appear as time passes, unless the schedule has ended." : "The coming dates show here."} />
        )}
      </SectionCard>
    </div>
  );
}

function PublishingTab({ series, onPatchSeries, onMergeSettings }) {
  const followPage = Boolean(series.settings?.followPage);
  const url = publicSeriesUrl(series.id);
  const copy = () =>
    navigator.clipboard.writeText(url).then(
      () => toast.success("Link copied."),
      () => toast.error("Couldn't copy the link."),
    );

  return (
    <SectionCard>
      <SettingsList>
        <SettingRow
          title="Status"
          description="Where this series is in its lifecycle."
          control={
            <Select
              value={series.status}
              onValueChange={(v) => onPatchSeries({ status: v })}
            >
              <SelectTrigger className="h-9 w-40 bg-surface-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SERIES_STATUS_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
        <SettingRow
          title="Visibility"
          description="The visibility you plan for this series. New events you add here start with it."
          control={
            <Select
              value={series.visibility}
              onValueChange={(v) => onPatchSeries({ visibility: v })}
            >
              <SelectTrigger className="h-9 w-40 bg-surface-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SERIES_VISIBILITY_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
        <SettingRow
          title="Public follow page"
          description="One page with the coming events of this series, where people can follow it and hear about new dates."
          checked={followPage}
          onCheckedChange={(v) => onMergeSettings({ followPage: v })}
        />
      </SettingsList>
      {followPage ? (
        <Field label="Follow page link" className="mt-4">
          <div className="flex items-center gap-2">
            <Input readOnly value={url} onFocus={(e) => e.target.select()} />
            <Button
              variant="outline"
              className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
              onClick={copy}
            >
              <Copy className="h-4 w-4" /> Copy
            </Button>
            <Button asChild variant="outline" size="icon" className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground">
              <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Open the follow page">
                <ExternalLink className="h-4 w-4" />
              </a>
            </Button>
          </div>
        </Field>
      ) : null}
    </SectionCard>
  );
}

export default SeriesDetailScreen;
