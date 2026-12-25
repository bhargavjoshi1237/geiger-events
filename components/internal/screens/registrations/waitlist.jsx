"use client";

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowUp,
  ChevronRight,
  Clock,
  Loader2,
  Settings2,
} from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { EditorHeader } from "@/components/internal/shared/editor_shell";
import {
  EmptyState,
  Field,
  ScreenHeader,
  SearchInput,
  SettingsList,
  SettingRow,
  Toolbar,
  LoadError,
  useLoadRetry,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Input } from "@geiger/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@geiger/ui/dialog";
import { LoadingArea } from "@geiger/ui";
import { listEvents, updateEventMeta } from "@/lib/supabase/events";
import { changeStatus, restoreRows } from "@/lib/registrations/decide";
import { listRegistrations } from "@/lib/supabase/registrations";
import { takesRsvp } from "@/lib/events/rsvp/rules";
import { useProject } from "@/context/project-context";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { DEFAULT_WAITLIST_RULES, offerState } from "@/lib/registrations/waitlist_rules";
import { countRegs, PipelineBar } from "./pipeline";
import { formatDate, formatDateTime, initials } from "./constants";

const PAGE_EVENTS = 60;
const PAGE_ROWS = 100;

const SORT_OPTIONS = [
  { value: "waiting-desc", label: "Most waiting" },
  { value: "waiting-asc", label: "Fewest waiting" },
  { value: "open-desc", label: "Most open spots" },
  { value: "date-asc", label: "Event date" },
  { value: "name-asc", label: "Name (A–Z)" },
];

function RulesDialog({ event, open, onOpenChange, onSaved }) {
  const [rules, setRules] = useState({
    ...DEFAULT_WAITLIST_RULES,
    ...(event?.waitlistRules || {}),
  });
  const [saving, setSaving] = useState(false);
  const sells = !takesRsvp(event);
  const set = (key) => (value) => setRules((r) => ({ ...r, [key]: value }));

  const save = async () => {
    setSaving(true);
    const res = await updateEventMeta(event.id, { waitlistRules: rules });
    setSaving(false);
    if (res === false) {
      toast.error("Couldn't save the rules.");
      return;
    }
    toast.success("Auto-promotion rules saved.");
    onSaved(event.id, rules);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-background">
        <DialogHeader>
          <DialogTitle>Auto-promotion rules</DialogTitle>
          <DialogDescription>
            How the waitlist for{" "}
            <span className="font-medium text-foreground">{event?.name}</span>{" "}
            promotes the next person when a spot opens.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <SettingsList>
            <SettingRow
              title="Auto-promote"
              description="When a place frees up, offer it to the next person in line. Checked every minute."
              checked={rules.autoPromote}
              onCheckedChange={set("autoPromote")}
            />
            <SettingRow
              title="Notify on promotion"
              description="Email the guest a link to claim the place. Without the email, they get the place straight away and aren't told."
              checked={rules.notify}
              onCheckedChange={set("notify")}
            />
          </SettingsList>
          <Field
            label="Claim window (hours)"
            hint={rules.notify ? "How long they have to claim it before it goes to the next person. 0 gives them the place without asking." : "Not used while the email is off."}
          >
            <Input
              type="number"
              min={0}
              max={720}
              disabled={!rules.notify}
              value={rules.claimWindowHours}
              onChange={(e) => set("claimWindowHours")(Number(e.target.value))}
              className="w-32"
            />
          </Field>
          {sells ? <p className="text-sm text-text-secondary">This event sells tickets, so the email asks the guest to book one. Tickets aren&apos;t held for them.</p> : null}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={saving}
            onClick={save}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save rules
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function WaitlistScreen() {
  const [regs, setRegs] = useState([]);
  const [events, setEvents] = useState([]);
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
    Promise.all([listRegistrations(projectId), listEvents(projectId)]).then(([rows, evts]) => {
      if (!alive) return;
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
        return {
          event,
          counts,
          cap,
          held,
          open: cap > 0 ? Math.max(0, cap - counts.seats - held) : 0,
          queue: list
            .filter((r) => r.status === "Waitlisted")
            .sort(
              (a, b) =>
                (a.waitlistPosition ?? Infinity) - (b.waitlistPosition ?? Infinity) ||
                (a.createdAt || "").localeCompare(b.createdAt || ""),
            )
            .map((r, i) => ({ ...r, place: i + 1 })),
        };
      })
      .filter((g) => g.queue.length > 0)
      .sort((a, b) => b.queue.length - a.queue.length);
  }, [regs, eventsById]);

  const handlePromote = async (eventId, count, targetId) => {
    const group = groups.find((g) => g.event.id === eventId);
    if (!group || !group.queue.length) return;
    if (targetId && group.open <= 0) return;
    const target = targetId
      ? group.queue.find((p) => p.id === targetId)
      : null;
    const toPromote = target ? [target] : group.queue.slice(0, count);
    if (!toPromote.length) return;
    const promotedIds = new Set(toPromote.map((p) => p.id));
    setRegs((prev) =>
      prev.map((r) => (promotedIds.has(r.id) ? { ...r, status: "Confirmed", waitlistPosition: null, claimExpiresAt: null } : r)),
    );
    await changeStatus(toPromote, "Confirmed", {
      notify: group.event.waitlistRules?.notify !== false,
      undo: (failed) => setRegs((prev) => restoreRows(prev, failed)),
    });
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
    const canPromote = openGroup.open > 0;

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
                {canPromote ? (
                  <span className="text-emerald-600 dark:text-emerald-400">{openGroup.open} open</span>
                ) : (
                  <span className="text-red-600 dark:text-red-400">full</span>
                )}
                {openGroup.held ? ` · ${openGroup.held} held for offers` : ""}
                {" · "}
                {openGroup.queue.length} waiting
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
                disabled={!canPromote}
                className="bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                onClick={() => handlePromote(openGroup.event.id, 1)}
              >
                <ArrowUp className="h-4 w-4" /> Promote next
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
                    <p className="truncate text-xs text-text-secondary">{r.email}{r.partySize > 1 ? ` · party of ${r.partySize}` : ""}</p>
                    {offerState(r) === "held" ? <p className="text-xs text-text-secondary">Offered a place until {new Date(r.claimExpiresAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p> : null}
                  </div>
                  <span className="hidden items-center gap-1 text-xs text-text-tertiary sm:flex">
                    <Clock className="h-3.5 w-3.5" />
                    {formatDateTime(r.createdAt)}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!canPromote}
                    className="text-muted-foreground hover:bg-surface-active hover:text-foreground disabled:opacity-40"
                    onClick={() => handlePromote(openGroup.event.id, 1, r.id)}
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
              Show more ({matches.length - shown.length} left)
            </Button>
          </div>
        ) : null}

        {rulesFor ? (
          <RulesDialog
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
                    {g.open > 0 ? (
                      <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {g.open} open
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-red-600 dark:text-red-400">full</span>
                    )}
                  </div>
                  <Button
                    size="sm"
                    disabled={g.open <= 0}
                    className="relative hidden shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 sm:inline-flex"
                    onClick={() => handlePromote(g.event.id, 1)}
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
                Show more events ({listMatches.length - listShown.length} left)
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="rounded-xl border border-border bg-surface-subtle">
          <EmptyState
            icon={Clock}
            title="No one's waiting"
            description="When an event fills up, people who register go on the waitlist and show up here, ready to promote."
          />
        </div>
      )}

      {rulesFor ? (
        <RulesDialog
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
