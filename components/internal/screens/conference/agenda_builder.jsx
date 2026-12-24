"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, CalendarDays, CalendarRange, LayoutList, MapPin, Mic, Pencil, Plus, ScanLine, Trash2, UsersRound } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { EditorHeader } from "@/components/internal/shared/editor_shell";
import {
  EmptyState,
  ScreenHeader,
  SearchInput,
  StatsBar,
  StatusPill,
  Toolbar,
  SegmentedTabs,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { ActionMenu, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, cn, LoadingArea } from "@geiger/ui";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { formatScheduleTime } from "@/lib/events/schedule_items";
import { useProject } from "@/context/project-context";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { listEvents } from "@/lib/supabase/events";
import { conferenceApi } from "@/lib/supabase/conference";
import { getUser } from "@/lib/supabase/user";
import { getSessionFigures } from "@/lib/supabase/agenda";
import { agendaTracks, dayLabelFor, findConflicts, sessionCapacity, sessionDay, speakerIdsOf } from "@/lib/agenda/sessions";
import { putBack, settle } from "@/lib/settle";
import { formatDate, EVENT_STATUS_MAP } from "@/components/internal/screens/events/sample_data";
import { SESSION_STATUS_MAP } from "./constants";
import { AgendaGrid, trackStyle } from "./agenda_grid";
import { AgendaPageCard } from "./agenda/agenda_page_card";
import { EMPTY_SESSION, SessionDialog, sessionToDraft } from "./agenda/session_dialog";
import { SessionPeople } from "./agenda/session_people";

const STATUS_VALUES = Object.keys(SESSION_STATUS_MAP);

const VIEW_TABS = [
  { value: "grid", label: "Grid", icon: CalendarRange },
  { value: "list", label: "List", icon: LayoutList },
];

const EVENT_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All Statuses" },
  { value: "On Sale", label: "On Sale" },
  { value: "Sold out", label: "Sold out" },
  { value: "Scheduled", label: "Scheduled" },
  { value: "Draft", label: "Draft" },
  { value: "Ended", label: "Ended" },
];
const AGENDA_FILTER_OPTIONS = [
  { value: "all", label: "All Events" },
  { value: "with", label: "With agenda" },
  { value: "without", label: "No agenda" },
];
const EVENT_SORT_OPTIONS = [
  { value: "date", label: "Sort: Date" },
  { value: "name", label: "Sort: Name" },
  { value: "sessions", label: "Sort: Sessions" },
];

const SESSION_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All Statuses" },
  ...STATUS_VALUES.map((s) => ({ value: s, label: s })),
];

const timeLabel = (v) => formatScheduleTime(v);

function AgendaBuilder({ event, sessions, speakers, onEventPatch, onBack, onCreate, onUpdate, onDelete }) {
  const [addOpen, setAddOpen] = useState(false);
  const [addDraft, setAddDraft] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [trackFilter, setTrackFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [view, setView] = useState("grid");
  const [figures, setFigures] = useState(() => new Map());
  const [figuresKey, setFiguresKey] = useState(0);
  const [peopleOf, setPeopleOf] = useState(null);

  useEffect(() => {
    let alive = true;
    getSessionFigures(event.id).then((map) => alive && map && setFigures(map));
    return () => {
      alive = false;
    };
  }, [event.id, figuresKey]);

  const conflicts = useMemo(() => findConflicts(sessions, speakers), [sessions, speakers]);
  const speakerNames = (s) => {
    const names = speakerIdsOf(s).map((id) => speakers.find((p) => p.id === id)?.name).filter(Boolean);
    return names.length ? names.join(", ") : s.config.speaker;
  };

  const trackIndex = useMemo(() => {
    const map = new Map(agendaTracks(sessions).map((t, i) => [t, i]));
    return (name) => map.get(name) ?? 0;
  }, [sessions]);

  const trackOptions = useMemo(() => {
    const tracks = [
      ...new Set(sessions.map((s) => s.config.track?.trim()).filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b));
    return [
      { value: "all", label: "All tracks" },
      ...tracks.map((t) => ({ value: t, label: t })),
    ];
  }, [sessions]);

  const visible = useMemo(
    () =>
      sessions.filter((s) => {
        if (trackFilter !== "all" && (s.config.track?.trim() || "") !== trackFilter)
          return false;
        if (statusFilter !== "all" && s.status !== statusFilter) return false;
        return true;
      }),
    [sessions, trackFilter, statusFilter],
  );

  const clearFilters = () => {
    setTrackFilter("all");
    setStatusFilter("all");
  };

  const groups = useMemo(() => {
    const byDay = new Map();
    for (const s of visible) {
      const key = sessionDay(s);
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key).push(s);
    }
    // Dates sort before names like "Day 1", and sessions without a day come last.
    const ordered = [...byDay.entries()].sort((a, b) => {
      if (a[0] === "") return 1;
      if (b[0] === "") return -1;
      return a[0].localeCompare(b[0], undefined, { numeric: true });
    });
    return ordered.map(([day, list]) => [
      list[0].config.day?.trim() || dayLabelFor(day) || day,
      [...list].sort((a, b) =>
        (a.config.startTime || "99:99").localeCompare(b.config.startTime || "99:99"),
      ),
    ]);
  }, [visible]);

  const stats = useMemo(
    () => [
      { label: "Sessions", value: String(sessions.length), footer: "On the agenda" },
      {
        label: "Days",
        value: String(new Set(sessions.map(sessionDay).filter(Boolean)).size),
        footer: "Scheduled",
      },
      {
        label: "Tracks",
        value: String(new Set(sessions.map((s) => s.config.track?.trim().toLowerCase()).filter(Boolean)).size),
        footer: "Parallel tracks",
      },
      {
        label: "On guests' schedules",
        value: String([...figures.values()].reduce((n, f) => n + f.going, 0)),
        footer: `${[...figures.values()].reduce((n, f) => n + f.attended, 0)} checked in to sessions`,
      },
    ],
    [sessions, figures],
  );

  const handleReschedule = (session, patch) =>
    onUpdate(session.id, { ...sessionToDraft(session), ...patch });

  return (
    <MainScreenWrapper>
      <EditorHeader
        back={{ label: "Agenda Builder", onClick: onBack }}
        title={event.name}
        meta={
          [event.date ? formatDate(event.date) : null, event.venue, event.city]
            .filter(Boolean)
            .join(" · ") || "Build the running order for this event."
        }
        actions={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => setAddOpen(true)}
          >
            <Plus className="h-4 w-4" /> Add session
          </Button>
        }
      />

      <StatsBar stats={stats} />

      <AgendaPageCard key={event.id} event={event} onPatch={onEventPatch} hasSessions={sessions.some((s) => s.status === "Scheduled" || s.status === "Live")} />

      {sessions.length > 0 ? (
        <Toolbar>
          <div className="flex flex-wrap items-center gap-2">
            <FilterDropdown
              value={trackFilter}
              onValueChange={setTrackFilter}
              options={trackOptions}
              height="h-9"
            />
            <FilterDropdown
              value={statusFilter}
              onValueChange={setStatusFilter}
              options={SESSION_STATUS_FILTER_OPTIONS}
              height="h-9"
            />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-text-tertiary">
              {visible.length} of {sessions.length} session{sessions.length === 1 ? "" : "s"}
            </span>
            <SegmentedTabs tabs={VIEW_TABS} value={view} onChange={setView} />
          </div>
        </Toolbar>
      ) : null}

      {sessions.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface-subtle">
          <EmptyState
            icon={CalendarClock}
            title="No sessions yet"
            description="Add your first session to start building this event's running order."
            action={
              <Button
                className="bg-primary text-primary-foreground hover:bg-primary/90"
                onClick={() => setAddOpen(true)}
              >
                <Plus className="h-4 w-4" /> Add session
              </Button>
            }
          />
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface-subtle">
          <EmptyState
            icon={CalendarClock}
            title="No sessions match your filters"
            description="Try a different track or status."
            action={
              <Button
                variant="outline"
                className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                onClick={clearFilters}
              >
                Clear filters
              </Button>
            }
          />
        </div>
      ) : view === "grid" ? (
        <AgendaGrid
          sessions={visible}
          allSessions={sessions}
          speakers={speakers}
          speakerNames={speakerNames}
          onEdit={(s) => setEditing({ id: s.id, session: sessionToDraft(s) })}
          onDelete={setDeleteTarget}
          onReschedule={handleReschedule}
          onAddAt={(prefill) => {
            setAddDraft({ ...EMPTY_SESSION, ...prefill });
            setAddOpen(true);
          }}
        />
      ) : (
        <div className="space-y-8">
          {groups.map(([day, list]) => (
            <div key={day || "unscheduled"} className="space-y-3">
              <div className="flex items-center gap-2 border-b border-border pb-2">
                <CalendarDays className="h-4 w-4 text-text-secondary" />
                <h2 className="text-sm font-semibold text-foreground">
                  {day || "Unscheduled"}
                </h2>
                <span className="text-xs text-text-tertiary">
                  {list.length} session{list.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="space-y-2">
                {list.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-start gap-4 rounded-xl border border-border bg-surface-card px-4 py-3"
                  >
                    <div className="w-20 shrink-0 pt-0.5">
                      <p className="text-sm font-semibold tabular-nums text-foreground">
                        {s.config.startTime ? timeLabel(s.config.startTime) : "—"}
                      </p>
                      {s.config.endTime ? (
                        <p className="text-xs tabular-nums text-text-tertiary">
                          {timeLabel(s.config.endTime)}
                        </p>
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-foreground">{s.name}</p>
                        <StatusPill status={s.status} map={SESSION_STATUS_MAP} />
                        {conflicts.ids.has(s.id) ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300"><AlertTriangle className="h-3 w-3" /> Double-booked</span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
                        {s.config.track ? (
                          <span className="inline-flex items-center gap-1">
                            <span
                              className={cn(
                                "h-1.5 w-1.5 rounded-full",
                                trackStyle(trackIndex(s.config.track.trim())).bar,
                              )}
                            />
                            {s.config.track}
                          </span>
                        ) : null}
                        {s.config.room ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3" /> {s.config.room}
                          </span>
                        ) : null}
                        {speakerNames(s) ? (
                          <span className="inline-flex items-center gap-1">
                            <Mic className="h-3 w-3" /> {speakerNames(s)}
                          </span>
                        ) : null}
                        {figures.get(s.id)?.going || sessionCapacity(s.config) ? (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <UsersRound className="h-3 w-3" /> {figures.get(s.id)?.going || 0}{sessionCapacity(s.config) ? ` of ${sessionCapacity(s.config)}` : " going"}
                            {figures.get(s.id)?.waiting ? `, ${figures.get(s.id).waiting} waiting` : ""}
                          </span>
                        ) : null}
                        {s.config.checkIn ? (
                          <span className="inline-flex items-center gap-1 tabular-nums"><ScanLine className="h-3 w-3" /> {figures.get(s.id)?.attended || 0} checked in</span>
                        ) : null}
                      </div>
                      {s.config.description ? (
                        <p className="mt-1 line-clamp-2 text-xs text-text-tertiary">
                          {s.config.description}
                        </p>
                      ) : null}
                    </div>
                    <ActionMenu
                      label={`Actions for ${s.name || "session"}`}
                      items={[
                        {
                          icon: Pencil,
                          label: "Edit",
                          onSelect: () => setEditing({ id: s.id, session: sessionToDraft(s) }),
                        },
                        { icon: UsersRound, label: "People", onSelect: () => setPeopleOf(s) },
                        { separator: true },
                        {
                          icon: Trash2,
                          label: "Delete",
                          variant: "destructive",
                          onSelect: () => setDeleteTarget(s),
                        },
                      ]}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <SessionDialog
        open={addOpen}
        onOpenChange={(o) => {
          setAddOpen(o);
          if (!o) setAddDraft(null);
        }}
        event={event}
        sessions={sessions}
        speakers={speakers}
        initial={addDraft}
        onSave={onCreate}
      />
      <SessionDialog
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        event={event}
        sessions={sessions}
        speakers={speakers}
        sessionId={editing?.id}
        initial={editing?.session}
        isEdit
        onSave={(draft) => {
          onUpdate(editing.id, draft);
          setEditing(null);
        }}
      />

      <SessionPeople session={peopleOf} onClose={() => { setPeopleOf(null); setFiguresKey((k) => k + 1); }} />

      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete session</DialogTitle>
            <DialogDescription>
              Delete{" "}
              <span className="font-medium text-foreground">{deleteTarget?.name}</span> from
              the agenda? This can&apos;t be undone.
              {figures.get(deleteTarget?.id)?.going ? ` ${figures.get(deleteTarget.id).going} people have it on their schedule and will be told it's off.` : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-red-500/90 text-white hover:bg-red-500"
              onClick={() => {
                onDelete(deleteTarget);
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

export function AgendaBuilderScreen() {
  const { projectId } = useProject();
  const { eventId, openEvent, closeEvent } = useWorkspaceUrl();
  const [events, setEvents] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [speakers, setSpeakers] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [agendaFilter, setAgendaFilter] = useState("all");
  const [sortBy, setSortBy] = useState("date");
  const [userId, setUserId] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      listEvents(projectId),
      conferenceApi.list(projectId, "session"),
      conferenceApi.list(projectId, "speaker"),
    ]).then(([evts, sess, people]) => {
      if (!alive) return;
      setEvents(evts ?? []);
      setSessions(sess ?? []);
      setSpeakers(people ?? []);
      setLoadFailed(Boolean(projectId) && (!evts || !sess));
      setLoading(false);
    });
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const selectedEvent = useMemo(
    () => (eventId ? events.find((e) => e.id === eventId) || null : null),
    [eventId, events],
  );

  const sessionCounts = useMemo(() => {
    const map = {};
    for (const s of sessions) {
      const id = s.config.eventId;
      if (id) map[id] = (map[id] || 0) + 1;
    }
    return map;
  }, [sessions]);

  const eventSessions = useMemo(
    () => (selectedEvent ? sessions.filter((s) => s.config.eventId === selectedEvent.id) : []),
    [sessions, selectedEvent],
  );

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = events.filter((e) => {
      if (statusFilter !== "all" && e.status !== statusFilter) return false;
      const count = sessionCounts[e.id] || 0;
      if (agendaFilter === "with" && count === 0) return false;
      if (agendaFilter === "without" && count > 0) return false;
      if (q && !`${e.name} ${e.venue} ${e.city}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "sessions")
        return (sessionCounts[b.id] || 0) - (sessionCounts[a.id] || 0);
      return (a.date || "9999-99-99").localeCompare(b.date || "9999-99-99");
    });
  }, [events, search, statusFilter, agendaFilter, sortBy, sessionCounts]);

  const hasEventFilters =
    search || statusFilter !== "all" || agendaFilter !== "all";
  const clearEventFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setAgendaFilter("all");
  };

  const handleCreate = (draft) => {
    const { name, status, ...rest } = draft;
    const record = {
      id: crypto.randomUUID(),
      module: "session",
      name: name.trim(),
      status,
      coverUrl: "",
      config: { ...rest, eventId: selectedEvent.id },
      createdBy: userId,
      projectId,
    };
    setSessions((prev) => [record, ...prev]);
    settle(conferenceApi.create(record), {
      success: "Session added.",
      error: `Couldn't add "${record.name}". Try again.`,
      undo: () => setSessions((prev) => prev.filter((s) => s.id !== record.id)),
      onSaved: (saved) => setSessions((prev) => prev.map((s) => (s.id === saved.id ? saved : s))),
    });
  };

  const handleUpdate = (id, draft) => {
    const { name, status, ...rest } = draft;
    const before = sessions.find((s) => s.id === id);
    setSessions((prev) =>
      prev.map((s) =>
        s.id === id
          ? { ...s, name: name.trim(), status, config: { ...s.config, ...rest } }
          : s,
      ),
    );
    settle(
      conferenceApi.update(id, {
        name: name.trim(),
        status,
        config: { ...rest, eventId: selectedEvent.id },
      }),
      {
        error: `Couldn't save "${name.trim()}". The last saved version is back.`,
        undo: () => setSessions((prev) => prev.map((s) => (s.id === id ? before : s))),
      },
    );
  };

  const handleDelete = (session) => {
    const index = sessions.findIndex((s) => s.id === session.id);
    setSessions((prev) => prev.filter((s) => s.id !== session.id));
    settle(conferenceApi.remove(session.id), {
      success: `Deleted "${session.name}".`,
      error: `Couldn't delete "${session.name}". Try again.`,
      undo: () => setSessions((prev) => putBack(prev, session, index)),
    });
  };

  if (selectedEvent) {
    return (
      <AgendaBuilder
        event={selectedEvent}
        sessions={eventSessions}
        speakers={speakers}
        onEventPatch={(patch) => setEvents((prev) => prev.map((e) => (e.id === selectedEvent.id ? { ...e, ...patch } : e)))}
        onBack={closeEvent}
        onCreate={handleCreate}
        onUpdate={handleUpdate}
        onDelete={handleDelete}
      />
    );
  }

  const totalSessions = sessions.length;
  const stats = [
    { label: "Events", value: String(events.length), footer: "In this project" },
    { label: "With agenda", value: String(Object.keys(sessionCounts).length), footer: "Have sessions" },
    { label: "Sessions", value: String(totalSessions), footer: "Across all events" },
    {
      label: "Live sessions",
      value: String(sessions.filter((s) => s.status === "Live").length),
      footer: "On air now",
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Agenda Builder"
        description="Pick an event to build its running order — sessions, tracks, rooms, and speakers, sequenced day by day."
      />

      <StatsBar stats={stats} />

      <Toolbar>
        <div className="flex flex-wrap items-center gap-2">
          <FilterDropdown
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={EVENT_STATUS_FILTER_OPTIONS}
            height="h-9"
          />
          <FilterDropdown
            value={agendaFilter}
            onValueChange={setAgendaFilter}
            options={AGENDA_FILTER_OPTIONS}
            height="h-9"
          />
          <FilterDropdown
            value={sortBy}
            onValueChange={setSortBy}
            options={EVENT_SORT_OPTIONS}
            height="h-9"
          />
        </div>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search events…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your agenda" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading events" />
      ) : filteredEvents.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface-subtle">
          <EmptyState
            icon={CalendarDays}
            title={events.length ? "No events match your filters" : "No events yet"}
            description={
              events.length
                ? "Try clearing the search, status, or agenda filters."
                : "Create an event under All Events, then build its agenda here."
            }
            action={
              hasEventFilters && events.length ? (
                <Button
                  variant="outline"
                  className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                  onClick={clearEventFilters}
                >
                  Clear filters
                </Button>
              ) : null
            }
          />
        </div>
      ) : (
        <div className="space-y-2">
          {filteredEvents.map((e) => {
            const count = sessionCounts[e.id] || 0;
            return (
              <button
                key={e.id}
                type="button"
                onClick={() => openEvent(e.id)}
                className="group flex w-full items-center gap-4 rounded-xl border border-border bg-surface-subtle p-4 text-left transition-colors hover:border-border-strong hover:bg-surface-hover"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-card text-muted-foreground">
                  <CalendarClock className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{e.name}</p>
                  <p className="mt-0.5 truncate text-xs text-text-secondary">
                    {[e.date ? formatDate(e.date) : null, e.venue, e.city]
                      .filter(Boolean)
                      .join(" · ") || "No date set"}
                  </p>
                </div>
                <StatusPill status={e.status} map={EVENT_STATUS_MAP} />
                <span className="hidden w-24 shrink-0 text-right text-xs font-medium text-text-secondary sm:block">
                  {count} session{count === 1 ? "" : "s"}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground group-hover:text-foreground">
                  {count ? "Edit agenda" : "Build agenda"}
                  <Plus className="h-3.5 w-3.5" />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </MainScreenWrapper>
  );
}

export default AgendaBuilderScreen;
