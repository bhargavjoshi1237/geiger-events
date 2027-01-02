"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowUp, ChevronRight, Clock, Settings2 } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { EditorHeader } from "@/components/internal/shared/editor_shell";
import {
  EmptyState,
  ScreenHeader,
  SearchInput,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { LoadingArea } from "@geiger/ui";
import { eventMoney } from "@/lib/events/money";
import { listEvents } from "@/lib/supabase/events";
import { changeStatus, restoreRows } from "@/lib/registrations/decide";
import { listRegistrations } from "@/lib/supabase/registrations";
import { listWaitlistEntries } from "@/lib/supabase/waitlist";
import { hasRoom } from "@/lib/waitlist/rules";
import { takesRsvp } from "@/lib/events/rsvp/rules";
import { useProject } from "@/context/project-context";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { offerState } from "@/lib/registrations/waitlist_rules";
import { countRegs, PipelineBar } from "./pipeline";
import { formatDate, formatDateTime, initials } from "./constants";
import { WaitlistRulesDialog } from "./waitlist_rules_dialog";

const PAGE_EVENTS = 60;
const PAGE_ROWS = 100;

const SORT_OPTIONS = [
  { value: "waiting-desc", label: "Most waiting" },
  { value: "waiting-asc", label: "Fewest waiting" },
  { value: "open-desc", label: "Most open spots" },
  { value: "date-asc", label: "Event date" },
  { value: "name-asc", label: "Name (A–Z)" },
];

const when = (iso) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const NOTES = { charge_failed: "Card refused", hold_ended: "Card hold ended", released: "Let their card go" };

// Where someone on the list stands, in a few words.
function placeStatus({ entry, ...guest }, money) {
  if (!entry) return offerState(guest) === "held" ? `Offered until ${when(guest.claimExpiresAt)}` : "";
  if (entry.state === "held") return `${money(entry.amount)} on hold until ${when(entry.hold_until)}`;
  if (entry.state === "taking") return "Charging their card";
  if (entry.state === "offered") return `Offered until ${when(entry.offer_until)}`;
  if (entry.state === "lapsed") return "Didn't claim their place";
  return (entry.state === "waiting" && NOTES[entry.note]) || "";
}

// Places left on an event with a limit. Tickets count as sold; an event without any counts the guests it confirmed.
function openPlaces(event, counts) {
  const cap = Number(event.capacity) || 0;
  if (!cap) return 0;
  return Math.max(0, event.tickets?.length ? cap + (Number(event.capacityBuffer) || 0) - (Number(event.sold) || 0) : cap - counts.seats);
}

export function WaitlistScreen() {
  const [regs, setRegs] = useState([]);
  const [events, setEvents] = useState([]);
  const [entries, setEntries] = useState(new Map());
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);
  const [rulesFor, setRulesFor] = useState(null);

  const [openEventId, setOpenEventId] = useState(null);
  const [listSearch, setListSearch] = useState("");
  const [listSort, setListSort] = useState("waiting-desc");
  const [listLimit, setListLimit] = useState(PAGE_EVENTS);
  const [detailSearch, setDetailSearch] = useState("");
  const [detailLimit, setDetailLimit] = useState(PAGE_ROWS);
  const { projectId } = useProject();

  useEffect(() => {
    let alive = true;
    Promise.all([listRegistrations(projectId), listEvents(projectId), listWaitlistEntries(projectId)]).then(([rows, evts, places]) => {
      if (!alive) return;
      setEntries(places ?? new Map());
      setRegs(rows ?? []);
      setEvents(evts ?? []);
      setLoadFailed(Boolean(projectId) && !rows);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, attempt, setLoadFailed]);

  const eventsById = useMemo(() => {
    const m = {};
    for (const e of events) m[e.id] = e;
    return m;
  }, [events]);

  const groups = useMemo(() => {
    const byEvent = {};
    for (const r of regs) (byEvent[r.eventId] ||= []).push(r);
    return Object.entries(byEvent)
      .map(([eventId, list]) => {
        const counts = countRegs(list);
        const event = eventsById[eventId] || { id: eventId, name: "Unknown event" };
        const cap = event.capacity || 0;
        const held = takesRsvp(event) ? list.filter((r) => offerState(r) === "held").reduce((sum, r) => sum + (Number(r.partySize) || 1), 0) : 0;
        const open = Math.max(0, openPlaces(event, counts) - held);
        return {
          event,
          counts,
          cap,
          held,
          open,
          queue: list
            .filter((r) => r.status === "Waitlisted")
            .sort(
              (a, b) =>
                (a.waitlistPosition ?? Infinity) - (b.waitlistPosition ?? Infinity) ||
                (a.createdAt || "").localeCompare(b.createdAt || ""),
            )
            .map((r, i) => {
              const entry = entries.get(r.id) || null;
              // Someone who picked a ticket needs that ticket to be free; anyone else needs an open place, or the one kept for them.
              const room = entry ? hasRoom(event, entry.ticket_id, entry.quantity) : open > 0 || offerState(r) === "held";
              return { ...r, place: i + 1, entry, canPromote: room && !["offered", "taking"].includes(entry?.state) };
            }),
        };
      })
      .filter((g) => g.queue.length > 0)
      .sort((a, b) => b.queue.length - a.queue.length);
  }, [regs, eventsById, entries]);

  const nextUp = (group) => group.queue.find((p) => p.canPromote && offerState(p) !== "held") || null;

  const handlePromote = async (group, person) => {
    if (!person) return;
    setRegs((prev) => prev.map((r) => (r.id === person.id ? { ...r, status: "Confirmed", waitlistPosition: null, claimExpiresAt: null } : r)));
    await changeStatus([person], "Confirmed", {
      notify: group.event.waitlistRules?.notify !== false,
      undo: (failed) => setRegs((prev) => restoreRows(prev, failed)),
    });
    // Holds, offers and places left all move when someone is promoted.
    const [evts, places] = await Promise.all([listEvents(projectId), listWaitlistEntries(projectId)]);
    if (evts) setEvents(evts);
    if (places) setEntries(places);
  };

  const handleRulesSaved = (eventId, rules) => {
    setEvents((prev) =>
      prev.map((e) => (e.id === eventId ? { ...e, waitlistRules: rules } : e)),
    );
  };

  const openGroup = groups.find((g) => g.event.id === openEventId) || null;

  if (openGroup) {
    const matches = openGroup.queue.filter((r) =>
      detailSearch
        ? `${r.name} ${r.email}`
            .toLowerCase()
            .includes(detailSearch.toLowerCase())
        : true,
    );
    const shown = matches.slice(0, detailLimit);
    const money = eventMoney(openGroup.event);
    const holding = openGroup.queue.filter((p) => p.entry?.state === "held").length;

    return (
      <MainScreenWrapper>
        <EditorHeader
          back={{
            label: "All Events",
            onClick: () => {
              setOpenEventId(null);
              setDetailSearch("");
              setDetailLimit(PAGE_ROWS);
            },
          }}
          title={openGroup.event.name}
          badges={
            openGroup.event.waitlistRules?.autoPromote ? (
              <span className="rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                Auto-promote on
              </span>
            ) : null
          }
          meta={
            <div className="flex items-center gap-3">
              <PipelineBar
                counts={openGroup.counts}
                capacity={openGroup.cap}
                className="flex-1"
                size="lg"
              />
              <span className="shrink-0 text-xs text-text-secondary tabular-nums">
                {openGroup.counts.seats}/{openGroup.cap || "∞"} ·{" "}
                {openGroup.open > 0 || nextUp(openGroup) ? (
                  <span className="text-emerald-600 dark:text-emerald-400">{openGroup.open > 0 ? `${openGroup.open} open` : "places open"}</span>
                ) : (
                  <span className="text-red-600 dark:text-red-400">full</span>
                )}
                {openGroup.held ? ` · ${openGroup.held} held for offers` : ""}
                {" · "}
                {openGroup.queue.length} waiting
                {holding ? ` · ${holding} with a card on hold` : ""}
              </span>
            </div>
          }
          actions={
            <>
              <Button
                variant="outline"
                className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                onClick={() => setRulesFor(openGroup.event)}
              >
                <Settings2 className="h-4 w-4" /> Rules
              </Button>
              <Button
                disabled={!nextUp(openGroup)}
                className="bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                onClick={() => handlePromote(openGroup, nextUp(openGroup))}
              >
                <ArrowUp className="h-4 w-4" /> Promote Next
              </Button>
            </>
          }
        />

        <Toolbar>
          <span className="text-sm text-text-tertiary">
            {detailSearch
              ? `${matches.length} of ${openGroup.queue.length} match`
              : `Showing ${shown.length} of ${openGroup.queue.length}`}
          </span>
          <SearchInput
            value={detailSearch}
            onChange={(v) => {
              setDetailSearch(v);
              setDetailLimit(PAGE_ROWS);
            }}
            placeholder="Search this waitlist…"
          />
        </Toolbar>

        {shown.length ? (
          <div className="overflow-hidden rounded-xl border border-border bg-surface-subtle">
            <div className="divide-y divide-border">
              {shown.map((r) => (
                <div key={r.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-card text-xs font-semibold tabular-nums text-text-secondary">
                    {r.place}
                  </span>
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface-card text-xs font-semibold text-foreground">
                    {initials(r.name) || "?"}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {r.name}
                    </p>
                    <p className="truncate text-xs text-text-secondary">
                      {[r.email, r.entry ? `${r.entry.quantity} × ${r.entry.ticket_name}` : r.partySize > 1 ? `party of ${r.partySize}` : ""].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {placeStatus(r, money) ? <span className="shrink-0 text-xs text-text-secondary">{placeStatus(r, money)}</span> : null}
                  <span className="hidden items-center gap-1 text-xs text-text-tertiary sm:flex">
                    <Clock className="h-3.5 w-3.5" />
                    {formatDateTime(r.createdAt)}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!r.canPromote}
                    className="text-muted-foreground hover:bg-surface-active hover:text-foreground disabled:opacity-40"
                    onClick={() => handlePromote(openGroup, r)}
                  >
                    <ArrowUp className="h-4 w-4" /> Promote
                  </Button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-surface-subtle">
            <EmptyState
              icon={Clock}
              title="No one matches your search"
              description="Try a different name or email."
            />
          </div>
        )}

        {shown.length < matches.length ? (
          <div className="flex justify-center">
            <Button
              variant="outline"
              className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
              onClick={() => setDetailLimit((l) => l + PAGE_ROWS)}
            >
              Show More ({matches.length - shown.length} Left)
            </Button>
          </div>
        ) : null}

        {rulesFor ? (
          <WaitlistRulesDialog
            event={rulesFor}
            open={!!rulesFor}
            onOpenChange={(o) => !o && setRulesFor(null)}
            onSaved={handleRulesSaved}
          />
        ) : null}
      </MainScreenWrapper>
    );
  }

  const listMatches = groups.filter((g) =>
    listSearch
      ? g.event.name.toLowerCase().includes(listSearch.toLowerCase())
      : true,
  );
  const listSorted = [...listMatches].sort((a, b) => {
    switch (listSort) {
      case "waiting-asc":
        return a.queue.length - b.queue.length;
      case "open-desc":
        return b.open - a.open;
      case "date-asc":
        return (a.event.date || "9999").localeCompare(b.event.date || "9999");
      case "name-asc":
        return a.event.name.localeCompare(b.event.name);
      default:
        return b.queue.length - a.queue.length;
    }
  });
  const listShown = listSorted.slice(0, listLimit);

  return (
    <MainScreenWrapper>
      <ScreenHeader
        title="Waitlist"
        description="Events with a queue. Open one to manage its waitlist, or promote the next person without leaving the list."
      />

      <Toolbar>
        <FilterDropdown
          value={listSort}
          onValueChange={setListSort}
          options={SORT_OPTIONS}
          height="h-9"
        />
        <SearchInput
          value={listSearch}
          onChange={(v) => {
            setListSearch(v);
            setListLimit(PAGE_EVENTS);
          }}
          placeholder="Search events…"
        />
      </Toolbar>

      {loadFailed ? (
        <LoadError what="your waitlist" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading waitlists" />
      ) : listShown.length ? (
        <>
          <div className="overflow-hidden rounded-xl border border-border bg-surface-subtle">
            <div className="divide-y divide-border">
              {listShown.map((g) => (
                <div
                  key={g.event.id}
                  className="relative flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-surface-hover"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {/* Stretched over the whole row, so Promote can sit beside it as its own button. */}
                      <button
                        type="button"
                        onClick={() => {
                          setOpenEventId(g.event.id);
                          setDetailSearch("");
                          setDetailLimit(PAGE_ROWS);
                        }}
                        className="truncate text-left font-medium text-foreground after:absolute after:inset-0"
                      >
                        {g.event.name}
                      </button>
                      {g.event.waitlistRules?.autoPromote ? (
                        <span className="shrink-0 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          Auto
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-xs text-text-secondary">
                      {g.event.date ? `${formatDate(g.event.date)} · ` : ""}
                      {g.counts.seats}/{g.cap || "∞"} confirmed
                    </p>
                    <PipelineBar
                      counts={g.counts}
                      capacity={g.cap}
                      size="sm"
                      className="mt-2 max-w-xs"
                    />
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold text-foreground tabular-nums">
                      {g.queue.length}
                    </p>
                    <p className="text-[11px] text-text-secondary">waiting</p>
                  </div>
                  <div className="shrink-0 text-right">
                    {g.open > 0 || nextUp(g) ? (
                      <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {g.open > 0 ? `${g.open} open` : "places open"}
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-red-600 dark:text-red-400">full</span>
                    )}
                  </div>
                  <Button
                    size="sm"
                    disabled={!nextUp(g)}
                    className="relative hidden shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 sm:inline-flex"
                    onClick={() => handlePromote(g, nextUp(g))}
                  >
                    <ArrowUp className="h-4 w-4" /> Promote
                  </Button>
                  <ChevronRight className="h-4 w-4 shrink-0 text-text-tertiary" />
                </div>
              ))}
            </div>
          </div>

          {listShown.length < listMatches.length ? (
            <div className="flex justify-center">
              <Button
                variant="outline"
                className="border-border bg-transparent text-muted-foreground hover:bg-surface-active hover:text-foreground"
                onClick={() => setListLimit((l) => l + PAGE_EVENTS)}
              >
                Show More Events ({listMatches.length - listShown.length} Left)
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="rounded-xl border border-border bg-surface-subtle">
          <EmptyState
            icon={Clock}
            title="No one's waiting"
            description="When tickets sell out, people can join the waitlist from the event page and show up here. Set its rules under RSVP Options in the event."
          />
        </div>
      )}

      {rulesFor ? (
        <WaitlistRulesDialog
          event={rulesFor}
          open={!!rulesFor}
          onOpenChange={(o) => !o && setRulesFor(null)}
          onSaved={handleRulesSaved}
        />
      ) : null}
    </MainScreenWrapper>
  );
}

export default WaitlistScreen;
