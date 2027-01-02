"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CalendarPlus, Copy, ExternalLink, Pencil, Plus, Trash2, X } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  ListPagination,
  usePagination,
} from "@/components/internal/shared/pagination";
import {
  DataTable,
  EmptyState,
  ScreenHeader,
  SearchInput,
  StatsBar,
  StatusPill,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import { Checkbox } from "@geiger/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import { ActionMenu } from "@geiger/ui/action-menu";
import { LoadingArea } from "@geiger/ui";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import {
  EVENT_STATUS_MAP,
  EVENT_TYPE_MAP,
  currency,
  formatDate,
  newEventId,
} from "./sample_data";
import {
  listEvents,
  createEvent,
  reuseEvent,
  updateEvent,
  softDeleteEvent,
} from "@/lib/supabase/events";
import { withDefaultDesign } from "@/lib/supabase/page_layouts";
import { getUser } from "@/lib/supabase/user";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { useProject } from "@/context/project-context";
import { useRbac } from "@/context/rbac-context";
import { useEventAccess } from "@/lib/events/use-event-access";
import { useDefaultOrganizer } from "@/lib/events/use-default-organizer";
import { putBack, settle } from "@/lib/settle";
import { leaveStart } from "@/lib/ai_builder/handoff";
import { useAiReady } from "./ai_builder/use_ai_status";
import { CreateEventDialog } from "./create_event/create_event_dialog";
import { MAX_BULK_EVENTS } from "@/lib/events/bulk_edit";
import { BulkEditDialog } from "./bulk_edit_dialog";
import { EventDetailScreen } from "./event_detail";

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All Statuses" },
  { value: "On Sale", label: "On Sale" },
  { value: "Sold out", label: "Sold out" },
  { value: "Scheduled", label: "Scheduled" },
  { value: "Draft", label: "Draft" },
  { value: "Ended", label: "Ended" },
];

const TYPE_FILTER_OPTIONS = [
  { value: "all", label: "All Types" },
  { value: "In-person", label: "In-person" },
  { value: "Online", label: "Online" },
  { value: "Hybrid", label: "Hybrid" },
];

function ProgressFill({ pct }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-border">
      <div
        className="h-full rounded-full bg-primary transition-[width]"
        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
      />
    </div>
  );
}

export function AllEventsScreen() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [createStart, setCreateStart] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [bulkIds, setBulkIds] = useState(null);
  const { eventId, openEvent, openEventSection, closeEvent } = useWorkspaceUrl();
  const { projectId } = useProject();
  const { can } = useRbac();
  const { canEdit: canCreate } = useEventAccess();
  const [userId, setUserId] = useState(null);
  const defaultOrganizer = useDefaultOrganizer();
  const aiReady = useAiReady(projectId);

  const selectedEvent = useMemo(
    () => (eventId ? events.find((e) => e.id === eventId) || null : null),
    [eventId, events],
  );

  useEffect(() => {
    let alive = true;
    listEvents(projectId).then((rows) => {
      if (!alive) return;
      if (rows) setEvents(rows);
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const filtered = useMemo(() => {
    return events.filter((e) => {
      if (status !== "all" && e.status !== status) return false;
      if (type !== "all" && e.type !== type) return false;
      if (
        search &&
        !`${e.name} ${e.venue} ${e.city}`
          .toLowerCase()
          .includes(search.toLowerCase())
      )
        return false;
      return true;
    });
  }, [events, search, status, type]);

  const pager = usePagination(filtered, { resetKey: `${search}|${status}|${type}` });

  const editable = (e) => can("events.event.edit", { scopeId: e.id }) || can("events.event.publish", { scopeId: e.id });
  // Only what the filters still show counts as chosen, so nothing out of sight gets edited.
  const chosen = filtered.filter((e) => selected.has(e.id) && editable(e));
  const pageRows = pager.pageItems.filter(editable);
  const pageChosen = pageRows.filter((e) => selected.has(e.id)).length;
  const choose = (rows, on) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const e of rows) if (on) next.add(e.id); else next.delete(e.id);
      return next;
    });

  const stats = useMemo(() => {
    const live = events.filter((e) =>
      ["On Sale", "Sold out"].includes(e.status),
    ).length;
    const sold = events.reduce((s, e) => s + e.sold, 0);
    const revenue = events.reduce((s, e) => s + e.revenue, 0);
    return [
      { label: "Total events", value: String(events.length), footer: `${live} on sale now` },
      { label: "Tickets sold", value: sold.toLocaleString("en-US"), footer: "Across all events" },
      { label: "Revenue", value: currency(revenue), footer: "Gross, before fees" },
      { label: "Avg. capacity", value: `${events.length ? Math.round(events.reduce((s, e) => s + (e.capacity ? e.sold / e.capacity : 0), 0) / events.length * 100) : 0}%`, footer: "Sell-through" },
    ];
  }, [events]);

  const openCreate = (start = null) => {
    setCreateStart(start);
    setCreateOpen(true);
  };

  const persistCreate = (event, success) => {
    settle(withDefaultDesign(event).then(createEvent), {
      success,
      error: `Couldn't create "${event.name}". Try again.`,
      undo: () => setEvents((prev) => prev.filter((e) => e.id !== event.id)),
      onSaved: (saved) => setEvents((prev) => prev.map((e) => (e.id === saved.id ? saved : e))),
    });
  };

  const newDraft = (fields) => ({
    id: newEventId(),
    name: "Untitled Event",
    status: "Draft",
    type: "In-person",
    date: "",
    time: "",
    venue: "TBD",
    venueId: null,
    address: "",
    city: "",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/London",
    capacity: 0,
    sold: 0,
    revenue: 0,
    visibility: "Public",
    organizer: defaultOrganizer,
    summary: "",
    coverUrl: "",
    gallery: [],
    createdBy: userId,
    projectId,
    ...fields,
  });

  const handleCreate = (draft) => {
    const newEvent = newDraft({ name: draft.name.trim(), type: draft.type, date: draft.date || "", time: draft.time || "", visibility: draft.visibility });
    setEvents((prev) => [newEvent, ...prev]);
    persistCreate(newEvent, `"${newEvent.name}" created as a draft.`);
  };

  // Returns true, null when the save failed, or false when the checklist kept the event a draft.
  const handleUpdate = async (id, changed) => {
    const before = events.find((e) => e.id === id) || {};
    const show = (values) => setEvents((prev) => prev.map((e) => (e.id === id ? { ...e, ...values } : e)));
    show(changed);
    const result = await updateEvent(id, changed);
    const ok = await settle(result, {
      error: result === false
        ? "This draft still has things to check, so it stays a draft."
        : "Couldn't save the event. Your edits are still in the editor, so try again.",
      undo: () => show(Object.fromEntries(Object.keys(changed).map((key) => [key, before[key]]))),
    });
    return ok || result;
  };

  const handleDelete = (event) => {
    setDeleteTarget(null);
    const index = events.findIndex((e) => e.id === event.id);
    setEvents((prev) => prev.filter((e) => e.id !== event.id));
    settle(softDeleteEvent(event.id), {
      success: `Deleted "${event.name}".`,
      error: `Couldn't delete "${event.name}". Try again.`,
      undo: () => setEvents((prev) => putBack(prev, event, index)),
    });
  };

  // Waits for the server, then opens the new draft on its checklist.
  const handleReuse = (event, { name, date }) =>
    settle(reuseEvent(event, { id: newEventId(), name, date, createdBy: userId }), {
      success: `"${name}" created as a draft.`,
      error: `Couldn't bring back "${event.name}". Try again.`,
      onSaved: (saved) => {
        setEvents((prev) => [saved, ...prev]);
        openEventSection(saved.id, "draftcheck");
      },
    });

  // The builder works on a saved draft, so this waits for one, then hands over what the person wrote and attached.
  const handleBuild = (message) =>
    settle(withDefaultDesign(newDraft()).then(createEvent), {
      error: "Couldn't start the event. Try again.",
      onSaved: (saved) => {
        leaveStart(saved.id, message);
        setEvents((prev) => [saved, ...prev]);
        openEventSection(saved.id, "builder");
      },
    });

  const handleViewPage = (event) => {
    if (typeof window !== "undefined") {
      window.open(
        `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/e/${event.id}`,
        "_blank",
        "noopener,noreferrer",
      );
    }
  };

  const selectColumn = {
    key: "select",
    headClassName: "w-10 pr-0",
    className: "w-10 pr-0",
    header: (
      <Checkbox
        aria-label="Select every event on this page"
        checked={pageChosen > 0 && pageChosen === pageRows.length ? true : pageChosen ? "indeterminate" : false}
        onCheckedChange={() => choose(pageRows, pageChosen < pageRows.length)}
      />
    ),
    render: (e) =>
      editable(e) ? (
        <Checkbox
          aria-label={`Select ${e.name}`}
          checked={selected.has(e.id)}
          onClick={(ev) => ev.stopPropagation()}
          onCheckedChange={(on) => choose([e], on === true)}
        />
      ) : null,
  };

  const columns = [
    ...(pageRows.length ? [selectColumn] : []),
    {
      key: "name",
      header: "Event",
      render: (e) => (
        <div className="flex flex-col gap-1">
          <span className="font-medium text-foreground">{e.name}</span>
          <span className="text-xs text-text-secondary">
            {[formatDate(e.date), e.time, [e.venue, e.city !== "Remote" && e.city].filter(Boolean).join(", ")]
              .filter(Boolean)
              .join(" · ") || "No date yet"}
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
      key: "type",
      header: "Format",
      render: (e) => (
        <Badge variant={EVENT_TYPE_MAP[e.type]?.variant || "neutral"}>
          {e.type}
        </Badge>
      ),
    },
    {
      key: "sellthrough",
      header: "Sell-through",
      render: (e) => {
        const pct = e.capacity
          ? Math.min(100, Math.round((e.sold / e.capacity) * 100))
          : 0;
        return (
          <div className="w-[150px] space-y-1.5">
            <ProgressFill pct={pct} />
            <p className="text-xs text-text-secondary">
              {e.sold.toLocaleString("en-US")} / {e.capacity.toLocaleString("en-US")} · {pct}%
            </p>
          </div>
        );
      },
    },
    {
      key: "revenue",
      header: "Revenue",
      align: "right",
      className: "text-right font-semibold tabular-nums text-foreground dark:text-white",
      render: (e) => currency(e.revenue),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      className: "text-right",
      render: (e) => (
        <ActionMenu
          label={`Actions for ${e.name}`}
          items={[
            { icon: Pencil, label: can("events.event.edit", { scopeId: e.id }) ? "Edit" : "Open", onSelect: () => openEvent(e.id) },
            ...(canCreate ? [{ icon: Copy, label: "Duplicate", onSelect: () => openCreate({ way: "reuse", eventId: e.id }) }] : []),
            { icon: ExternalLink, label: "View page", onSelect: () => handleViewPage(e) },
            ...(can("events.event.delete", { scopeId: e.id })
              ? [{ separator: true }, { icon: Trash2, label: "Delete", variant: "destructive", onSelect: () => setDeleteTarget(e) }]
              : []),
          ]}
        />
      ),
    },
  ];

  if (selectedEvent) {
    return (
      <EventDetailScreen
        event={selectedEvent}
        events={events}
        onBack={closeEvent}
        onUpdate={handleUpdate}
        onSaved={(id, partial) => setEvents((prev) => prev.map((e) => (e.id === id ? { ...e, ...partial } : e)))}
        onDelete={(ev) => {
          handleDelete(ev);
          closeEvent();
        }}
      />
    );
  }

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="All Events"
        description="Every event in your workspace: drafts, on sale, and past. Search, filter, and manage them all from here."
        actions={
          canCreate ? (
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={() => openCreate()}
            >
              <Plus className="h-4 w-4" /> Create Event
            </Button>
          ) : null
        }
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <div className="flex items-center gap-2">
          <FilterDropdown
            value={status}
            onValueChange={setStatus}
            options={STATUS_FILTER_OPTIONS}
            height="h-9"
          />
          <FilterDropdown
            value={type}
            onValueChange={setType}
            options={TYPE_FILTER_OPTIONS}
            height="h-9"
          />
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search events, venues, cities…"
        />
      </Toolbar>

      {loading ? (
        <LoadingArea panel label="Loading Events" />
      ) : loadFailed ? (
        <LoadError what="your events" onRetry={retryLoad} />
      ) : (
        <div className="space-y-5">
          <DataTable
            columns={columns}
            data={pager.pageItems}
            getRowKey={(e) => e.id}
            onRowClick={(e) => openEvent(e.id)}
            empty={
              <div className="rounded-xl border border-border bg-surface-subtle">
                <EmptyState
                  icon={CalendarPlus}
                  title={
                    events.length
                      ? "No events match your filters"
                      : "No events yet"
                  }
                  description={
                    events.length
                      ? "Try clearing the search or filters, or create a new event to get started."
                      : "Create your first event to start selling tickets and collecting RSVPs."
                  }
                  action={
                    canCreate ? (
                      <Button
                        className="bg-primary text-primary-foreground hover:bg-primary/90"
                        onClick={() => openCreate()}
                      >
                        <Plus className="h-4 w-4" /> Create Event
                      </Button>
                    ) : null
                  }
                />
              </div>
            }
          />
          <ListPagination {...pager} itemLabel="events" />
          {chosen.length ? (
            <div
              role="region"
              aria-label="Selected events"
              className="sticky bottom-4 z-20 mx-auto flex w-fit max-w-full items-center gap-2 rounded-[10px] border border-border bg-surface-dialog py-1.5 pl-3.5 pr-1.5 shadow-xl"
            >
              <span className="mr-2 text-sm font-medium text-foreground">
                {chosen.length} selected
              </span>
              <Button
                size="sm"
                disabled={chosen.length > MAX_BULK_EVENTS}
                title={chosen.length > MAX_BULK_EVENTS ? `Edit up to ${MAX_BULK_EVENTS} events at a time` : undefined}
                onClick={() => setBulkIds(chosen.map((e) => e.id))}
              >
                <Pencil className="h-3.5 w-3.5" /> Edit Together
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 shrink-0 text-muted-foreground"
                aria-label="Clear selection"
                onClick={() => setSelected(new Set())}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {bulkIds ? (
        <BulkEditDialog
          ids={bulkIds}
          onClose={() => setBulkIds(null)}
          onSaved={(rows) => {
            const saved = new Map(rows.map((e) => [e.id, e]));
            setEvents((prev) => prev.map((e) => saved.get(e.id) || e));
          }}
        />
      ) : null}

      <CreateEventDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        start={createStart}
        events={events}
        aiReady={aiReady}
        onBuild={handleBuild}
        onCreate={handleCreate}
        onReuse={handleReuse}
      />

      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete event</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <span className="font-medium text-foreground">
                {deleteTarget?.name}
              </span>
              ? This action can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => handleDelete(deleteTarget)}
            >
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MainScreenWrapper>
  );
}

export default AllEventsScreen;
