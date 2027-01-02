"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Armchair, CheckCircle2, Loader2, Search, UserCheck } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import {
  EmptyState,
  LoadError,
  ScreenHeader,
  SearchInput,
  Toolbar,
} from "@/components/internal/shared/screen_kit";
import { useConfirm } from "@/components/internal/shared/use_confirm";
import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@geiger/ui/select";
import { useProject } from "@/context/project-context";
import { listEvents } from "@/lib/supabase/events";
import { admitCheckinAsMember, lookupGuests } from "@/lib/supabase/checkin";
import { PAYMENT_DUE, blockedMessage, rowKey } from "@/lib/checkin/scan";
import { CapacityOverrideDialog } from "@/components/checkin_routes/capacity_override_dialog";
import { ListPagination, usePageState } from "@/components/internal/shared/pagination";
import FilterDropdown from "@/components/internal/screens/overview/filter_dropdown";
import { soonestFirst } from "./event_link_card";

import { LogoLoading } from "@geiger/ui";

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "Confirmed", label: "Confirmed" },
  { value: "Pending", label: "Pending" },
  { value: "Waitlisted", label: "Waitlisted" },
  { value: "Declined", label: "Declined" },
  { value: "Cancelled", label: "Cancelled" },
  { value: "Refunded", label: "Refunded" },
];

const CHECKIN_FILTER_OPTIONS = [
  { value: "all", label: "All attendees" },
  { value: "in", label: "Checked in" },
  { value: "out", label: "Not checked in" },
];

const SORT_OPTIONS = [
  { value: "name-asc", label: "Name (A–Z)" },
  { value: "name-desc", label: "Name (Z–A)" },
  { value: "recent", label: "Newest first" },
  { value: "party-desc", label: "Largest party" },
];

function GuestRow({ guest, busy, onAdmit }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface-subtle p-3.5">
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-foreground">{guest.name || "No name"}</span>
          <Badge variant="neutral" className="font-mono text-[11px]">{guest.ticketCode}</Badge>
          {guest.admissible ? null : <Badge variant="warning">{guest.status || "Not confirmed"}</Badge>}
        </div>
        <p className="mt-0.5 truncate text-xs text-text-secondary">
          {[guest.email || "No email", guest.ticketName, guest.partySize > 1 ? `party of ${guest.partySize}` : ""].filter(Boolean).join(" · ")}
        </p>
        {guest.seatLabel ? (
          <p className="mt-1 flex items-start gap-1.5 text-sm font-medium text-foreground">
            <Armchair className="mt-0.5 h-4 w-4 shrink-0 text-text-tertiary" />
            <span className="min-w-0 break-words">{guest.seatLabel}</span>
          </p>
        ) : null}
      </div>
      {guest.checkedIn ? (
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4" /> Checked in
        </span>
      ) : (
        <Button className="shrink-0 bg-primary text-primary-foreground hover:bg-primary/90" disabled={busy || !guest.admissible} onClick={() => onAdmit(guest)}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserCheck className="h-4 w-4" />}
          Check In
        </Button>
      )}
    </div>
  );
}

export function NameSearchLookupScreen() {
  const { projectId } = useProject();
  const [events, setEvents] = useState(null);
  const [eventId, setEventId] = useState("");
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("name-asc");
  const [found, setFound] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busyKey, setBusyKey] = useState(null);
  const [overrideTarget, setOverrideTarget] = useState(null);
  const { confirm, dialog } = useConfirm();
  const asked = useRef(0);

  const { page, pageSize, ...pager } = usePageState(found?.total ?? 0, { resetKey: `${eventId}|${query}|${status}|${filter}|${sort}` });

  useEffect(() => {
    let alive = true;
    listEvents(projectId).then((rows) => {
      if (!alive) return;
      const list = soonestFirst(rows ?? []);
      setEvents(list);
      setEventId((id) => (list.some((e) => e.id === id) ? id : list[0]?.id || ""));
    });
    return () => {
      alive = false;
    };
  }, [projectId]);

  // The database searches, so wait for a pause in typing.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);

  const load = useCallback(() => {
    if (!eventId) return;
    const mine = (asked.current += 1);
    lookupGuests(eventId, { query, filter, status, sort, page, pageSize }).then((res) => {
      if (asked.current !== mine) return;
      setFailed(!res);
      setFound((prev) => (res ? { ...res, eventId } : prev));
    });
  }, [eventId, query, filter, status, sort, page, pageSize]);

  useEffect(load, [load]);

  const mark = (guest) => setFound((f) => ({ ...f, rows: f.rows.map((r) => (rowKey(r) === rowKey(guest) ? { ...r, checkedIn: true } : r)) }));

  // Same admit as the gate scanners: ticket status, duplicates and Capacity Control caps all apply.
  const admit = async (guest, overrideReason = null) => {
    const name = guest.name || "this guest";
    if (found?.checkId && !overrideReason) {
      const ok = await confirm({ title: "Check their ID", description: `The name on the ID should be ${name}.`, action: "ID Matches, Check In" });
      if (!ok) return;
    }
    setBusyKey(rowKey(guest));
    const res = await admitCheckinAsMember({ eventId, registrationId: guest.registrationId, orderId: guest.orderId, name: guest.name, staff: "Name search", overrideReason });
    setBusyKey(null);
    const seat = guest.seatLabel || undefined;
    if (!res) toast.error("Couldn't record the check-in. Try again.");
    else if (res.ok) {
      mark(guest);
      if (res.paymentDue) toast.warning(`Checked in ${name}, payment outstanding.`, { description: seat ? `${seat}. ${PAYMENT_DUE}` : PAYMENT_DUE, duration: 7000 });
      else toast.success(res.override ? `Checked in ${name}. Capacity override recorded.` : `Checked in ${name}.`, { description: seat });
    } else if (res.reason === "no_reentry") toast.warning(`${name} has left, and the ticket is for a single entry.`);
    else if (res.already) {
      mark(guest);
      toast.warning(`${name} is already checked in.`, { description: seat });
    } else if (res.capacity) setOverrideTarget({ guest, name: guest.name, party: res.party, zone: res.zone, occupancy: res.occupancy, cap: res.cap });
    else toast.error(res.blocked ? blockedMessage(res.reason, guest.name) : "Couldn't record the check-in. Try again.");
  };

  const confirmOverride = async (reason) => {
    if (!overrideTarget) return;
    await admit(overrideTarget.guest, reason);
    setOverrideTarget(null);
  };

  const filtered = Boolean(query) || status !== "all" || filter !== "all";
  const clear = () => {
    setText("");
    setQuery("");
    setStatus("all");
    setFilter("all");
  };
  const ready = found?.eventId === eventId;

  let body;
  if (events && !eventId) body = <EmptyState icon={Search} title="No events yet" description="Create an event to look up its guests." />;
  else if (failed) body = <LoadError what="the guest list" onRetry={load} />;
  else if (!events || !ready) {
    body = (
      <div className="flex items-center justify-center rounded-xl border border-border bg-surface-subtle px-6 py-16">
        <LogoLoading size={40} label="Loading guests" />
      </div>
    );
  } else if (!found.rows.length) {
    body = (
      <div className="rounded-xl border border-border bg-surface-subtle">
        <EmptyState
          icon={Search}
          title={filtered ? "No matches" : "No guests yet"}
          description={filtered ? "Try a different name, email or filter. A ticket number has to be complete." : "Ticket buyers and registrations for this event show here."}
          action={filtered ? <Button variant="ghost" onClick={clear}>Clear Filters</Button> : undefined}
        />
      </div>
    );
  } else {
    body = (
      <div className="space-y-3">
        <div className="grid gap-2">
          {found.rows.map((g) => <GuestRow key={rowKey(g)} guest={g} busy={busyKey === rowKey(g)} onAdmit={admit} />)}
        </div>
        <ListPagination {...pager} page={page} pageSize={pageSize} itemLabel="guests" />
      </div>
    );
  }

  return (
    <MainScreenWrapper>
      <ScreenHeader title="Name-search Lookup" description="Find a guest who can't show their code by name, email or ticket number, and check them in." />
      <Toolbar>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={eventId} onValueChange={setEventId}>
            <SelectTrigger aria-label="Event" className="h-9 w-full bg-surface-card sm:w-auto sm:max-w-[220px]">
              <SelectValue placeholder={events ? "Pick an event" : "Loading events…"} />
            </SelectTrigger>
            <SelectContent>
              {(events || []).map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <FilterDropdown value={status} onValueChange={setStatus} options={STATUS_FILTER_OPTIONS} placeholder="All statuses" height="h-9" />
          <FilterDropdown value={filter} onValueChange={setFilter} options={CHECKIN_FILTER_OPTIONS} placeholder="All attendees" height="h-9" />
          <FilterDropdown value={sort} onValueChange={setSort} options={SORT_OPTIONS} placeholder="Sort" height="h-9" />
        </div>
        <SearchInput value={text} onChange={setText} placeholder="Search name, email, ticket #…" />
      </Toolbar>
      {body}
      <CapacityOverrideDialog target={overrideTarget} onOpenChange={(open) => !open && setOverrideTarget(null)} onConfirm={confirmOverride} />
      {dialog}
    </MainScreenWrapper>
  );
}

export default NameSearchLookupScreen;
