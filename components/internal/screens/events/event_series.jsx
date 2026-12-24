"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Plus, Layers, Settings2, Trash2 } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  DataTable,
  EmptyState,
  Field,
  ScreenHeader,
  SearchInput,
  StatsBar,
  StatusPill,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { flagField } from "@/components/internal/shared/flag_field";
import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import { Input } from "@geiger/ui/input";
import { Textarea } from "@geiger/ui/textarea";
import { ActionMenu } from "@geiger/ui/action-menu";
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
import { LoadingArea } from "@geiger/ui";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import {
  EVENTS,
  EVENT_SERIES,
  EVENT_STATUS_MAP,
  SERIES_CADENCE_OPTIONS,
  SERIES_STATUS_FILTER_OPTIONS,
  SERIES_VISIBILITY_OPTIONS,
  emptySeriesSettings,
  formatDate,
  newId,
} from "./sample_data";
import {
  listSeries,
  createSeries,
  updateSeries,
  mergeSeriesSettings,
  softDeleteSeries,
  setEventSeries,
} from "@/lib/supabase/series";
import {
  listEvents,
  createEvent,
  updateEvent,
} from "@/lib/supabase/events";
import { getUser } from "@/lib/supabase/user";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { useProject } from "@/context/project-context";
import { useDefaultOrganizer } from "@/lib/events/use-default-organizer";
import { useEventAccess } from "@/lib/events/use-event-access";
import { putBack, settle } from "@/lib/settle";
import { SeriesDetailScreen } from "./series_detail";

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
};

const EMPTY_DRAFT = {
  name: "",
  cadence: "Monthly",
  visibility: "Public",
  description: "",
};

function CreateSeriesDialog({ open, onOpenChange, onCreate }) {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const set = (k) => (value) => setDraft((d) => ({ ...d, [k]: value }));

  const submit = () => {
    if (!draft.name.trim()) {
      flagField("Series name", "Give your series a name first.");
      return;
    }
    onCreate({ ...draft, name: draft.name.trim() });
    setDraft(EMPTY_DRAFT);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-background">
        <DialogHeader>
          <DialogTitle>New event series</DialogTitle>
          <DialogDescription>
            Bundle recurring or themed events so attendees can follow them
            together.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Series name" htmlFor="series-name">
            <Input
              id="series-name"
              value={draft.name}
              onChange={(e) => set("name")(e.target.value)}
              placeholder="e.g. First Friday Meetup"
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Cadence">
              <Select value={draft.cadence} onValueChange={set("cadence")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SERIES_CADENCE_OPTIONS.map((o) => (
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
          <Field label="Description">
            <Textarea
              rows={2}
              value={draft.description}
              onChange={(e) => set("description")(e.target.value)}
              placeholder="What ties these events together?"
            />
          </Field>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={submit}
          >
            Create series
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EventSeriesScreen() {
  const [seriesList, setSeriesList] = useState(EVENT_SERIES);
  const [events, setEvents] = useState(EVENTS);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [userId, setUserId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const { openEventInTab } = useWorkspaceUrl();
  const { projectId } = useProject();
  const defaultOrganizer = useDefaultOrganizer();
  const { canEdit, canDelete } = useEventAccess();

  useEffect(() => {
    let alive = true;
    Promise.all([listSeries(projectId), listEvents(projectId)]).then(([rows, evts]) => {
      if (!alive) return;
      if (rows) setSeriesList(rows);
      if (evts) setEvents(evts);
      setLoadFailed(Boolean(projectId) && (!rows || !evts));
      setLoading(false);
    });
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const eventsBySeries = useMemo(() => {
    const map = {};
    for (const e of events) {
      if (!e.seriesId) continue;
      (map[e.seriesId] ||= []).push(e);
    }
    return map;
  }, [events]);

  const nextDateFor = (id) => {
    const dates = (eventsBySeries[id] || [])
      .map((e) => e.date)
      .filter((d) => d && d >= todayISO())
      .sort();
    return dates[0] || null;
  };

  const filtered = useMemo(() => {
    return seriesList.filter((s) => {
      if (status !== "all" && s.status !== status) return false;
      if (search && !s.name.toLowerCase().includes(search.toLowerCase()))
        return false;
      return true;
    });
  }, [seriesList, search, status]);

  const stats = useMemo(() => {
    const grouped = Object.values(eventsBySeries).reduce(
      (s, arr) => s + arr.length,
      0,
    );
    const live = seriesList.filter((s) =>
      ["On Sale", "Scheduled"].includes(s.status),
    ).length;
    return [
      { label: "Series", value: String(seriesList.length), footer: `${live} active` },
      { label: "Grouped events", value: String(grouped), footer: "Across all series" },
      {
        label: "Avg. per series",
        value: seriesList.length
          ? String(Math.round((grouped / seriesList.length) * 10) / 10)
          : "0",
        footer: "Events each",
      },
    ];
  }, [seriesList, eventsBySeries]);

  const handleCreate = (draft) => {
    const series = {
      id: newId(),
      name: draft.name,
      description: draft.description || "",
      status: "Draft",
      cadence: draft.cadence,
      visibility: draft.visibility,
      settings: emptySeriesSettings(),
      createdBy: userId,
      projectId,
    };
    setSeriesList((prev) => [series, ...prev]);
    settle(createSeries(series), {
      success: `Series "${series.name}" created.`,
      error: `Couldn't create "${series.name}". Try again.`,
      undo: () => setSeriesList((prev) => prev.filter((s) => s.id !== series.id)),
      onSaved: (saved) =>
        setSeriesList((prev) => prev.map((s) => (s.id === saved.id ? saved : s))),
    });
  };

  const restoreSeries = (before) => () =>
    setSeriesList((prev) => prev.map((s) => (s.id === before.id ? before : s)));

  const handlePatchSeries = (id, patch) => {
    const before = seriesList.find((s) => s.id === id);
    setSeriesList((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    );
    settle(updateSeries(id, patch), {
      error: "Couldn't save the series. The last saved version is back.",
      undo: restoreSeries(before),
    });
  };

  const handleMergeSettings = (id, patch) => {
    const before = seriesList.find((s) => s.id === id);
    setSeriesList((prev) =>
      prev.map((s) =>
        s.id === id ? { ...s, settings: { ...s.settings, ...patch } } : s,
      ),
    );
    settle(mergeSeriesSettings(id, patch), {
      error: "Couldn't save the series settings. The last saved version is back.",
      undo: restoreSeries(before),
    });
  };

  const handleDelete = (series) => {
    const index = seriesList.findIndex((s) => s.id === series.id);
    const members = eventsBySeries[series.id] || [];
    const memberIds = new Set(members.map((e) => e.id));
    setEvents((prev) =>
      prev.map((e) =>
        e.seriesId === series.id ? { ...e, seriesId: null } : e,
      ),
    );
    setSeriesList((prev) => prev.filter((s) => s.id !== series.id));
    if (selectedId === series.id) setSelectedId(null);
    // Events are detached only once the series is gone, so a refused delete leaves the series whole.
    settle(softDeleteSeries(series.id), {
      success: `Deleted "${series.name}".`,
      error: `Couldn't delete "${series.name}". Try again.`,
      undo: () => {
        setSeriesList((prev) => putBack(prev, series, index));
        setEvents((prev) =>
          prev.map((e) => (memberIds.has(e.id) ? { ...e, seriesId: series.id } : e)),
        );
      },
      onSaved: () => members.forEach((e) => setEventSeries(e.id, null)),
    });
  };

  const handleSetEventSeries = (eventId, seriesId) => {
    const evt = events.find((e) => e.id === eventId);
    const evtName = evt?.name || "event";
    setEvents((prev) =>
      prev.map((e) => (e.id === eventId ? { ...e, seriesId } : e)),
    );
    settle(setEventSeries(eventId, seriesId), {
      success: seriesId
        ? `Added "${evtName}" to the series.`
        : `Removed "${evtName}" from the series.`,
      error: seriesId
        ? `Couldn't add "${evtName}" to the series. Try again.`
        : `Couldn't remove "${evtName}" from the series. Try again.`,
      undo: () =>
        setEvents((prev) =>
          prev.map((e) => (e.id === eventId ? { ...e, seriesId: evt?.seriesId ?? null } : e)),
        ),
    });
  };

  const handlePatchEvent = (eventId, patch) => {
    const before = events.find((e) => e.id === eventId);
    setEvents((prev) =>
      prev.map((e) => (e.id === eventId ? { ...e, ...patch } : e)),
    );
    settle(updateEvent(eventId, patch), {
      error: `Couldn't save "${before?.name || "the event"}". The last saved version is back.`,
      undo: () => setEvents((prev) => prev.map((e) => (e.id === eventId ? before : e))),
    });
  };

  const handleCreateEventInSeries = (seriesId) => {
    const series = seriesList.find((s) => s.id === seriesId);
    const defaults = series?.settings?.defaults || {};
    const id = newId();
    const draftEvent = {
      id,
      name: `${series?.name || "Series"} event`,
      status: "Draft",
      type: defaults.type || "In-person",
      date: "",
      time: "",
      venue: "TBD",
      address: "",
      city: "",
      timezone: defaults.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/London",
      capacity: defaults.capacity || 0,
      sold: 0,
      revenue: 0,
      visibility: defaults.visibility || series?.visibility || "Public",
      organizer: defaults.organizer || defaultOrganizer,
      summary: "",
      coverUrl: "",
      gallery: [],
      seriesId,
      createdBy: userId,
      projectId,
    };
    setEvents((prev) => [draftEvent, ...prev]);
    settle(createEvent(draftEvent), {
      success: "Added a new draft event to the series.",
      error: "Couldn't add the draft event. Try again.",
      undo: () => setEvents((prev) => prev.filter((e) => e.id !== id)),
    });
  };

  // The server saved the schedule and may have created events, so the list is read again.
  const handleScheduleSaved = async (id, { cadence, recurrence, created }) => {
    setSeriesList((prev) => prev.map((s) => (s.id === id ? { ...s, cadence, settings: { ...s.settings, recurrence } } : s)));
    const rows = created ? await listEvents(projectId) : null;
    if (rows) setEvents(rows);
  };

  const selectedSeries = selectedId
    ? seriesList.find((s) => s.id === selectedId) || null
    : null;

  if (selectedSeries) {
    return (
      <SeriesDetailScreen
        series={selectedSeries}
        events={events}
        onBack={() => setSelectedId(null)}
        onPatchSeries={(patch) => handlePatchSeries(selectedSeries.id, patch)}
        onMergeSettings={(patch) =>
          handleMergeSettings(selectedSeries.id, patch)
        }
        onSetEventSeries={handleSetEventSeries}
        onPatchEvent={handlePatchEvent}
        onScheduleSaved={(saved) => handleScheduleSaved(selectedSeries.id, saved)}
        onCreateEventInSeries={handleCreateEventInSeries}
        onOpenEvent={(id) => openEventInTab(id, "All Events")}
      />
    );
  }

  const columns = [
    {
      key: "name",
      header: "Series",
      render: (s) => {
        const count = (eventsBySeries[s.id] || []).length;
        return (
          <div className="flex flex-col gap-1">
            <span className="font-medium text-foreground">{s.name}</span>
            <span className="text-xs text-text-secondary">
              {count} event{count === 1 ? "" : "s"}
              {s.description ? ` · ${s.description}` : ""}
            </span>
          </div>
        );
      },
    },
    {
      key: "cadence",
      header: "Cadence",
      render: (s) => <Badge variant="neutral">{s.cadence}</Badge>,
    },
    {
      key: "next",
      header: "Next event",
      render: (s) => {
        const next = nextDateFor(s.id);
        return (
          <span className="text-sm text-muted-foreground">
            {next ? formatDate(next) : "—"}
          </span>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      render: (s) => <StatusPill status={s.status} map={EVENT_STATUS_MAP} />,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (s) => (
        <ActionMenu
          label={`Actions for ${s.name}`}
          items={[
            { icon: Settings2, label: "Manage", onSelect: () => setSelectedId(s.id) },
            ...(canDelete ? [{ separator: true }, { icon: Trash2, label: "Delete", variant: "destructive", onSelect: () => setDeleteTarget(s) }] : []),
          ]}
        />
      ),
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Event Series"
        description="Group related events, set shared defaults and create coming dates on a schedule."
        actions={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={!canEdit}
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="h-4 w-4" /> New series
          </Button>
        }
      />


      <Toolbar>
        <FilterDropdown
          value={status}
          onValueChange={setStatus}
          options={SERIES_STATUS_FILTER_OPTIONS}
          height="h-9"
        />
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search series…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your event series" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading series" />
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          getRowKey={(s) => s.id}
          onRowClick={(s) => setSelectedId(s.id)}
          empty={
            <div className="rounded-xl border border-border bg-surface-subtle">
              <EmptyState
                icon={Layers}
                title={
                  seriesList.length
                    ? "No series match your filters"
                    : "No event series yet"
                }
                description={
                  seriesList.length
                    ? "Try clearing the search or filters, or create a new series."
                    : "Create a series to group recurring or themed events together."
                }
                action={
                  <Button
                    className="bg-primary text-primary-foreground hover:bg-primary/90"
                    disabled={!canEdit}
                    onClick={() => setCreateOpen(true)}
                  >
                    <Plus className="h-4 w-4" /> New series
                  </Button>
                }
              />
            </div>
          }
        />
      )}

      <CreateSeriesDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreate={handleCreate}
      />

      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete series</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <span className="font-medium text-foreground">
                {deleteTarget?.name}
              </span>
              ? Its events stay in your workspace but leave the series. This
              action can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => {
                handleDelete(deleteTarget);
                setDeleteTarget(null);
              }}
            >
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MainScreenWrapper>
  );
}

export default EventSeriesScreen;
