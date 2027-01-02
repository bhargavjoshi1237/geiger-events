"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarDays, ChevronRight, Download, Inbox, UserPlus, Users } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  DataTable,
  EmptyState,
  ScreenHeader,
  SearchInput,
  SegmentedTabs,
  StatusPill,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import { LoadingArea } from "@geiger/ui";
import { useProject } from "@/context/project-context";
import { listEvents } from "@/lib/supabase/events";
import {
  listRegistrations,
  createRegistration,
  softDeleteRegistration,
} from "@/lib/supabase/registrations";
import { changeStatus, restoreRows } from "@/lib/registrations/decide";
import { putBack, settle } from "@/lib/settle";
import { getUser } from "@/lib/supabase/user";
import {
  REGISTRATION_STATUS_MAP,
  SOURCE_MAP,
  EVENT_TYPE_MAP_LITE,
  dateParts,
  formatDate,
  formatDateTime,
} from "./constants";
import { countRegs, PipelineBar, PipelineChips } from "./pipeline";
import {
  RegistrationDrawer,
  AddRegistrantDialog,
  RemoveRegistrationDialog,
} from "./registration_drawer";
import { EventRegistrationsDetail } from "./event_registrations";
import { downloadCsv } from "./csv";
import { listRegistrationAnswers } from "@/lib/supabase/guest_answers";

const PAGE_EVENTS = 60;
const PAGE_PEOPLE = 100;

const VIEW_TABS = [
  { value: "events", label: "By Event", icon: Inbox },
  { value: "people", label: "All People", icon: Users },
];

function initials(name) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts[1]?.[0] || "")).toUpperCase();
}

// The row's left anchor. A stacked date reads differently on every row, which a
// repeated calendar glyph never did; the icon is only the no-date fallback.
function DateBlock({ iso }) {
  const parts = dateParts(iso);
  if (!parts) {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-card text-text-tertiary">
        <CalendarDays className="h-4 w-4" />
      </div>
    );
  }
  return (
    <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center gap-px rounded-lg bg-surface-card">
      <span className="text-[11px] font-semibold uppercase leading-none tracking-wider text-text-secondary">
        {parts.month}
      </span>
      <span className="text-sm font-semibold leading-none text-foreground tabular-nums">
        {parts.day}
      </span>
    </div>
  );
}

// One event as a list row: identity on the left, where it stands on the right.
// The status breakdown replaces the old full-width bar — most events sit near
// 0% capacity, so the bar spent a whole row saying nothing.
function EventCard({ event, counts, onOpen }) {
  const cap = Number(event.capacity) || 0;
  const over = cap > 0 && counts.seats > cap;
  const full = cap > 0 && counts.seats >= cap;
  const pct = cap > 0 ? Math.min(100, Math.round((counts.seats / cap) * 100)) : null;
  const parts = dateParts(event.date);
  const offYear = parts && parts.year !== new Date().getFullYear() ? parts.year : null;
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`${event.name} · ${formatDate(event.date)}`}
      className="group flex w-full items-center gap-3.5 rounded-xl border border-border bg-surface-subtle px-4 py-3 text-left transition-colors hover:border-border-strong hover:bg-surface-hover"
    >
      <DateBlock iso={event.date} />

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-medium text-foreground">{event.name}</span>
          <Badge variant={EVENT_TYPE_MAP_LITE[event.type] || "neutral"}>
            {event.type}
          </Badge>
          {full ? (
            <Badge variant={over ? "danger" : "warning"}>
              {over ? "Over capacity" : "Full"}
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {offYear ? (
            <span className="text-xs text-text-tertiary tabular-nums">{offYear}</span>
          ) : null}
          <PipelineChips counts={counts} className="gap-x-3" />
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <div className="flex w-32 flex-col items-end gap-1.5">
          <span className="text-sm font-semibold text-foreground tabular-nums">
            {counts.seats}
            <span className="font-normal text-text-secondary">/{cap || "∞"}</span>
            <span className="ml-1 text-xs font-normal text-text-tertiary">seats</span>
          </span>
          {cap > 0 ? (
            <div className="flex w-full items-center gap-2">
              <PipelineBar counts={counts} capacity={cap} size="sm" className="flex-1" />
              <span className="w-7 shrink-0 text-right text-[11px] text-text-tertiary tabular-nums">
                {pct}%
              </span>
            </div>
          ) : (
            <span className="text-[11px] text-text-tertiary">No limit</span>
          )}
        </div>
        <ChevronRight className="h-4 w-4 text-text-tertiary transition-colors group-hover:text-foreground" />
      </div>
    </button>
  );
}

export function RegistrationsScreen() {
  const [regs, setRegs] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [search, setSearch] = useState("");
  const [view, setView] = useState("events");
  const [eventLimit, setEventLimit] = useState(PAGE_EVENTS);
  const [peopleLimit, setPeopleLimit] = useState(PAGE_PEOPLE);
  const [openEventId, setOpenEventId] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [peopleOpenId, setPeopleOpenId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [userId, setUserId] = useState(null);
  const { projectId } = useProject();
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([listRegistrations(projectId), listEvents(projectId)]).then(([rows, evts]) => {
      if (!alive) return;
      setRegs(rows ?? []);
      setEvents(evts ?? []);
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    getUser().then((u) => alive && setUserId(u?.id || null));
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const eventNames = useMemo(() => {
    const m = {};
    for (const e of events) m[e.id] = e.name;
    return m;
  }, [events]);

  const regsByEvent = useMemo(() => {
    const m = {};
    for (const r of regs) (m[r.eventId] ||= []).push(r);
    return m;
  }, [regs]);

  const eventCards = useMemo(() => {
    return events
      .map((event) => ({
        event,
        list: regsByEvent[event.id] || [],
        counts: countRegs(regsByEvent[event.id] || []),
      }))
      .filter((c) => c.list.length > 0)
      .filter((c) =>
        search ? c.event.name.toLowerCase().includes(search.toLowerCase()) : true,
      )
      .sort((a, b) => {
        const aAct = a.counts.Pending + a.counts.Waitlisted;
        const bAct = b.counts.Pending + b.counts.Waitlisted;
        if (aAct !== bAct) return bAct - aAct;
        return b.counts.total - a.counts.total;
      });
  }, [events, regsByEvent, search]);

  const handleCreate = (draft) => {
    const reg = {
      id: crypto.randomUUID(),
      eventId: draft.eventId,
      name: draft.name.trim(),
      email: (draft.email || "").trim(),
      phone: (draft.phone || "").trim(),
      status: draft.status || "Confirmed",
      source: "Organizer",
      partySize: Number(draft.partySize) || 1,
      plusOnes: [],
      dietary: (draft.dietary || "").trim(),
      accessibility: (draft.accessibility || "").trim(),
      answers: {},
      waitlistPosition: null,
      createdBy: userId,
      projectId,
      createdAt: new Date().toISOString(),
    };
    setRegs((prev) => [reg, ...prev]);
    settle(createRegistration(reg), {
      success: `Added ${reg.name}.`,
      error: `Couldn't add ${reg.name}. Please try again.`,
      undo: () => setRegs((prev) => prev.filter((r) => r.id !== reg.id)),
      onSaved: (saved) => setRegs((prev) => prev.map((r) => (r.id === saved.id ? saved : r))),
    });
  };

  const moveTo = (list, next) => {
    const ids = new Set(list.map((r) => r.id));
    setRegs((prev) => prev.map((r) => (ids.has(r.id) ? { ...r, status: next } : r)));
    return changeStatus(list, next, {
      by: userId,
      onSaved: (saved) => setRegs((prev) => prev.map((r) => (r.id === saved.id ? saved : r))),
      undo: (failed) => setRegs((prev) => restoreRows(prev, failed)),
    });
  };

  const handleStatusChange = (reg, next) => {
    if (reg.status !== next) moveTo([reg], next);
  };

  const handleBulkStatus = (ids, next) => {
    const wanted = new Set(ids);
    const list = regs.filter((r) => wanted.has(r.id) && r.status !== next);
    return list.length ? moveTo(list, next) : undefined;
  };

  const handleDelete = (reg) => {
    const index = regs.indexOf(reg);
    setRegs((prev) => prev.filter((r) => r.id !== reg.id));
    settle(softDeleteRegistration(reg.id), {
      success: `Removed ${reg.name}.`,
      error: `Couldn't remove ${reg.name}. Please try again.`,
      undo: () => setRegs((prev) => putBack(prev, reg, index)),
    });
  };

  const handleExportAll = async () => {
    if (!regs.length) {
      toast.error("No registrations to export yet.");
      return;
    }
    setExporting(true);
    const answers = await listRegistrationAnswers({ projectId, registrations: regs });
    setExporting(false);
    if (!answers) {
      toast.error("Couldn't load the answers, so nothing was exported. Try again.");
      return;
    }
    downloadCsv(
      [
        { header: "Name", value: (r) => r.name },
        { header: "Email", value: (r) => r.email },
        { header: "Event", value: (r) => eventNames[r.eventId] || "" },
        { header: "Status", value: (r) => r.status },
        { header: "Source", value: (r) => r.source },
        { header: "Party", value: (r) => r.partySize },
        { header: "Joining", value: (r) => (r.attending === "online" ? "Online" : r.attending ? "In person" : "") },
        { header: "Dietary", value: (r) => r.dietary },
        { header: "Accessibility", value: (r) => r.accessibility },
        { header: "Answers", value: (r) => answers.get(r.id) || "" },
        { header: "Registered", value: (r) => formatDateTime(r.createdAt) },
      ],
      regs,
      "registrations.csv",
    );
    toast.success(`Exported ${regs.length} registrations.`);
  };

  const openEvent = events.find((e) => e.id === openEventId) || null;
  if (openEvent) {
    return (
      <EventRegistrationsDetail
        event={openEvent}
        regs={regsByEvent[openEvent.id] || []}
        eventNames={eventNames}
        onBack={() => setOpenEventId(null)}
        onStatusChange={handleStatusChange}
        onBulkStatus={handleBulkStatus}
        onDelete={handleDelete}
        onCreate={handleCreate}
      />
    );
  }

  const peopleFiltered = regs.filter((r) =>
    search
      ? `${r.name} ${r.email} ${eventNames[r.eventId] || ""}`
          .toLowerCase()
          .includes(search.toLowerCase())
      : true,
  );
  const peopleSelected = regs.find((r) => r.id === peopleOpenId) || null;

  const peopleColumns = [
    {
      key: "person",
      header: "Person",
      render: (r) => (
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface-card text-xs font-semibold text-foreground">
            {initials(r.name)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate font-medium text-foreground">
                {r.name || "Unnamed"}
              </span>
              {r.partySize > 1 ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-surface-card px-1.5 py-0.5 text-[11px] font-medium text-text-secondary tabular-nums">
                  <UserPlus className="h-3 w-3" />
                  {r.partySize - 1}
                </span>
              ) : null}
            </div>
            <span className="block truncate text-xs text-text-secondary">
              {r.email || "No email"}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: "event",
      header: "Event",
      render: (r) => (
        <span className="text-sm text-text-secondary">
          {eventNames[r.eventId] || "—"}
        </span>
      ),
    },
    {
      key: "source",
      header: "Source",
      render: (r) => (
        <Badge variant={SOURCE_MAP[r.source]?.variant || "neutral"}>
          {r.source}
        </Badge>
      ),
    },
    {
      key: "registered",
      header: "Registered",
      render: (r) => (
        <span className="text-xs text-text-secondary tabular-nums">
          {r.createdAt ? formatDate(r.createdAt) : "—"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      align: "right",
      className: "text-right",
      render: (r) => <StatusPill status={r.status} map={REGISTRATION_STATUS_MAP} />,
    },
  ];

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Registrations"
        description="Everyone coming to your events: organised by event, with what needs your attention up top."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
              disabled={exporting}
              onClick={handleExportAll}
            >
              <Download className="h-4 w-4" /> Export
            </Button>
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={() => setCreateOpen(true)}
            >
              <UserPlus className="h-4 w-4" /> Add Registrant
            </Button>
          </div>
        }
      />

      <Toolbar>
        <SegmentedTabs tabs={VIEW_TABS} value={view} onChange={setView} />

        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setEventLimit(PAGE_EVENTS);
            setPeopleLimit(PAGE_PEOPLE);
          }}
          placeholder={view === "events" ? "Search events…" : "Search name, email, event…"}
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your registrations" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading registrations" />
      ) : view === "events" ? (
        eventCards.length ? (
          <>
            <div className="grid gap-3">
              {eventCards.slice(0, eventLimit).map(({ event, counts }) => (
                <EventCard
                  key={event.id}
                  event={event}
                  counts={counts}
                  onOpen={() => setOpenEventId(event.id)}
                />
              ))}
            </div>
            {eventCards.length > eventLimit ? (
              <div className="flex justify-center">
                <Button
                  variant="outline"
                  className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                  onClick={() => setEventLimit((l) => l + PAGE_EVENTS)}
                >
                  Show More Events ({eventCards.length - eventLimit} Left)
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <div className="rounded-xl border border-border bg-surface-subtle">
            <EmptyState
              icon={UserPlus}
              title={regs.length ? "No events match your search" : "No registrations yet"}
              description={
                regs.length
                  ? "Try a different search."
                  : "Registrations from your event pages land here, grouped by event. You can also add one by hand."
              }
              action={
                regs.length ? (
                  <Button
                    variant="outline"
                    className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                    onClick={() => setSearch("")}
                  >
                    Clear Filters
                  </Button>
                ) : (
                  <Button
                    className="bg-primary text-primary-foreground hover:bg-primary/90"
                    onClick={() => setCreateOpen(true)}
                  >
                    <UserPlus className="h-4 w-4" /> Add Registrant
                  </Button>
                )
              }
            />
          </div>
        )
      ) : (
        <>
          <DataTable
            columns={peopleColumns}
            data={peopleFiltered.slice(0, peopleLimit)}
            getRowKey={(r) => r.id}
            onRowClick={(r) => setPeopleOpenId(r.id)}
            empty={
              <div className="rounded-xl border border-border bg-surface-subtle">
                <EmptyState
                  icon={Users}
                  title="No one matches your search"
                  description="Try a different name, email, or event."
                />
              </div>
            }
          />
          {peopleFiltered.length > peopleLimit ? (
            <div className="flex justify-center">
              <Button
                variant="outline"
                className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                onClick={() => setPeopleLimit((l) => l + PAGE_PEOPLE)}
              >
                Show More ({peopleFiltered.length - peopleLimit} Left)
              </Button>
            </div>
          ) : null}
        </>
      )}

      <AddRegistrantDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        events={events}
        onCreate={handleCreate}
      />

      <RegistrationDrawer
        reg={peopleSelected}
        eventName={peopleSelected ? eventNames[peopleSelected.eventId] : ""}
        onStatusChange={handleStatusChange}
        onDelete={(r) => setDeleteTarget(r)}
        onClose={() => setPeopleOpenId(null)}
      />

      <RemoveRegistrationDialog
        target={deleteTarget}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={(r) => {
          handleDelete(r);
          setDeleteTarget(null);
          setPeopleOpenId(null);
        }}
      />
    </MainScreenWrapper>
  );
}

export default RegistrationsScreen;
